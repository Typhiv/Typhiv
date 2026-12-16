//! Réponse reçue au fil de l'eau : ce que l'IA pense et écrit s'affiche pendant qu'elle travaille. Chaque service envoie des
//! petits morceaux ; on les montre, et on les recolle en UNE réponse au format habituel, lue ensuite par `parse_reply` ou
//! `parse_step` comme avant. Un service qui répond d'un bloc malgré la demande est lu normalement.
use super::*;
use std::sync::Arc;

/// Morceau à montrer : « start » (un essai commence, oublier le précédent), « thought » (réflexion), « text », « code » (arguments d'un outil).
pub type Watcher = Arc<dyn Fn(&'static str, &str) + Send + Sync>;

tokio::task_local! { static WATCHER: Watcher; }

/// Exécute une question en montrant sa réponse au fil de l'eau.
pub async fn watched<T>(show: Watcher, fut: impl std::future::Future<Output = T>) -> T {
    WATCHER.scope(show, fut).await
}

pub(super) fn watcher() -> Option<Watcher> {
    WATCHER.try_with(Clone::clone).ok()
}

/// La même demande, en réclamant une réponse au fil de l'eau.
pub fn streaming(kind: Kind, p: &Prepared) -> Prepared {
    let mut q = p.clone();
    if kind == Kind::Gemini {
        q.url = q.url.replace(":generateContent", ":streamGenerateContent?alt=sse");
    } else {
        q.body["stream"] = json!(true);
    }
    // Compte des jetons : en option, et refusée par certains services « compatibles ».
    if kind == Kind::Openai && ["nvidia.com", "openai.com", "openrouter.ai", "groq.com"].iter().any(|s| q.url.contains(s)) {
        q.body["stream_options"] = json!({ "include_usage": true });
    }
    q
}

/// Ajoute un texte à la fin d'un champ (créé au besoin).
fn append(v: &mut Value, key: &str, s: &str) {
    let old = v[key].as_str().unwrap_or_default();
    v[key] = json!(format!("{old}{s}"));
}

/// Recolle les morceaux d'une réponse.
pub struct Assembly {
    kind: Kind,
    v: Value,
    done: bool,
    /// Au moins un morceau lisible est arrivé.
    heard: bool,
}

impl Assembly {
    pub fn new(kind: Kind) -> Self {
        let v = match kind {
            Kind::Openai => json!({ "choices": [{ "message": { "role": "assistant" } }] }),
            Kind::Ollama => json!({ "message": { "role": "assistant" } }),
            Kind::Gemini | Kind::Claude => json!({}),
        };
        Self { kind, v, done: false, heard: false }
    }

    /// Une ligne reçue. Err : le service annonce une panne au milieu de sa réponse (son texte d'origine).
    pub fn line(&mut self, line: &str, show: &dyn Fn(&'static str, &str)) -> std::result::Result<(), String> {
        let line = line.trim();
        let data = if self.kind == Kind::Ollama { line } else { line.strip_prefix("data:").map_or("", str::trim) };
        if data == "[DONE]" {
            self.done = true;
            return Ok(());
        }
        let Ok(c) = serde_json::from_str::<Value>(data) else { return Ok(()) }; // ligne vide, commentaire, nom d'événement
        self.heard = true;
        if !c["error"].is_null() {
            return Err(data.to_string());
        }
        let say = |what: &'static str, s: &Value| if let Some(s) = s.as_str().filter(|s| !s.is_empty()) { show(what, s) };
        match self.kind {
            Kind::Openai => self.openai(&c, &say),
            Kind::Ollama => {
                let (m, to) = (&c["message"], &mut self.v["message"]);
                for (k, what) in [("thinking", "thought"), ("content", "text")] {
                    if let Some(s) = m[k].as_str() {
                        append(to, k, s);
                    }
                    say(what, &m[k]);
                }
                for t in m["tool_calls"].as_array().into_iter().flatten() {
                    push(&mut to["tool_calls"], t.clone());
                    show("code", &t["function"]["arguments"].to_string());
                }
                if c["done"] == true {
                    self.done = true;
                    for k in ["done_reason", "prompt_eval_count", "eval_count"] {
                        self.v[k] = c[k].clone();
                    }
                }
            }
            Kind::Gemini => {
                for k in ["usageMetadata", "promptFeedback"] {
                    if !c[k].is_null() {
                        self.v[k] = c[k].clone();
                    }
                }
                self.done |= !c["promptFeedback"]["blockReason"].is_null();
                let from = &c["candidates"][0];
                for p in from["content"]["parts"].as_array().into_iter().flatten() {
                    say(if p["thought"] == true { "thought" } else { "text" }, &p["text"]);
                    if p["functionCall"].is_object() {
                        show("code", &p["functionCall"]["args"].to_string());
                    }
                    if !self.v["candidates"].is_array() {
                        self.v["candidates"] = json!([{ "content": { "role": "model", "parts": [] } }]);
                    }
                    push(&mut self.v["candidates"][0]["content"]["parts"], p.clone());
                }
                if from["finishReason"].is_string() {
                    self.done = true;
                    if !self.v["candidates"].is_array() {
                        self.v["candidates"] = json!([{}]);
                    }
                    self.v["candidates"][0]["finishReason"] = from["finishReason"].clone();
                }
            }
            Kind::Claude => self.claude(&c, &say),
        }
        Ok(())
    }

    fn openai(&mut self, c: &Value, say: &dyn Fn(&'static str, &Value)) {
        if c["usage"].is_object() {
            self.v["usage"] = c["usage"].clone();
        }
        let from = &c["choices"][0];
        if from["finish_reason"].is_string() {
            self.done = true;
            self.v["choices"][0]["finish_reason"] = from["finish_reason"].clone();
        }
        let d = &from["delta"];
        let to = &mut self.v["choices"][0]["message"];
        for k in ["content", "reasoning_content", "reasoning"] {
            if let Some(s) = d[k].as_str() {
                append(to, k, s);
            }
        }
        for x in d["reasoning_details"].as_array().into_iter().flatten() {
            push(&mut to["reasoning_details"], x.clone());
        }
        // Certains services donnent la réflexion sous les deux noms : montrée une seule fois.
        say("thought", if d["reasoning_content"].is_string() { &d["reasoning_content"] } else { &d["reasoning"] });
        say("text", &d["content"]);
        for t in d["tool_calls"].as_array().into_iter().flatten() {
            say("code", &t["function"]["arguments"]);
            if !to["tool_calls"].is_array() {
                to["tool_calls"] = json!([]);
            }
            let Some(list) = to["tool_calls"].as_array_mut() else { continue };
            // Le morceau complète un outil déjà commencé (même numéro ; sans numéro : le dernier), ou en commence un autre.
            let new_id = t["id"].as_str().filter(|s| !s.is_empty());
            let at = match t["index"].as_u64() {
                Some(i) => list.iter().position(|x| x["index"] == i),
                None => list.len().checked_sub(1).filter(|&i| new_id.is_none_or(|id| list[i]["id"] == id)),
            };
            match at {
                Some(i) => {
                    if let Some(s) = t["function"]["arguments"].as_str() {
                        append(&mut list[i]["function"], "arguments", s);
                    }
                    if list[i]["function"]["name"].as_str().unwrap_or_default().is_empty() && t["function"]["name"].is_string() {
                        list[i]["function"]["name"] = t["function"]["name"].clone();
                    }
                }
                None => list.push(t.clone()),
            }
        }
    }

    fn claude(&mut self, c: &Value, say: &dyn Fn(&'static str, &Value)) {
        let i = c["index"].as_u64().unwrap_or(0) as usize;
        match c["type"].as_str() {
            Some("message_start") if c["message"].is_object() => {
                self.v = c["message"].clone();
                self.v["content"] = json!([]);
            }
            Some("content_block_start") => {
                say("text", &c["content_block"]["text"]);
                push(&mut self.v["content"], c["content_block"].clone());
            }
            Some("content_block_delta") => {
                let d = &c["delta"];
                let Some(b) = self.v["content"].get_mut(i) else { return };
                match d["type"].as_str() {
                    Some("text_delta") => append(b, "text", d["text"].as_str().unwrap_or_default()),
                    Some("thinking_delta") => append(b, "thinking", d["thinking"].as_str().unwrap_or_default()),
                    Some("signature_delta") => append(b, "signature", d["signature"].as_str().unwrap_or_default()),
                    Some("input_json_delta") => append(b, "partial", d["partial_json"].as_str().unwrap_or_default()),
                    _ => {}
                }
                say("text", &d["text"]);
                say("thought", &d["thinking"]);
                say("code", &d["partial_json"]);
            }
            Some("content_block_stop") => {
                let Some(b) = self.v["content"].get_mut(i).and_then(Value::as_object_mut) else { return };
                if let Some(s) = b.remove("partial") {
                    // Illisible (réponse coupée) : gardé en texte, l'erreur est dite à l'IA comme pour les autres services.
                    b.insert("input".into(), serde_json::from_str(s.as_str().unwrap_or_default()).unwrap_or(s));
                }
            }
            Some("message_delta") => {
                for (k, x) in c["delta"].as_object().into_iter().flatten() {
                    self.v[k.as_str()] = x.clone();
                }
                for (k, x) in c["usage"].as_object().into_iter().flatten() {
                    self.v["usage"][k.as_str()] = x.clone();
                }
            }
            Some("message_stop") => self.done = true,
            _ => {}
        }
    }

    /// La réponse entière ; None : la connexion s'est arrêtée avant la fin.
    pub fn finish(mut self) -> Option<Value> {
        for t in self.v.pointer_mut("/choices/0/message/tool_calls").and_then(Value::as_array_mut).into_iter().flatten() {
            if let Some(o) = t.as_object_mut() {
                o.remove("index");
            }
        }
        self.done.then_some(self.v)
    }
}

fn push(list: &mut Value, x: Value) {
    match list.as_array_mut() {
        Some(l) => l.push(x),
        None => *list = json!([x]),
    }
}

/// Lit la réponse au fil de l'eau. Err(texte) : panne annoncée par le service ; Ok(None) : connexion coupée avant la fin.
pub(super) async fn read(kind: Kind, resp: &mut reqwest::Response, wait: Duration, show: &Watcher) -> std::result::Result<Option<Value>, ReadError> {
    let mut a = Assembly::new(kind);
    let mut buf: Vec<u8> = vec![];
    loop {
        // Pas de durée limite tant que l'IA écrit : seul un long silence arrête l'attente.
        let part = match tokio::time::timeout(wait, resp.chunk()).await {
            Err(_) => return Err(ReadError::Silent),
            Ok(Err(_)) => return Ok(None),
            Ok(Ok(p)) => p,
        };
        let end = part.is_none();
        buf.extend_from_slice(&part.unwrap_or_default());
        if end {
            buf.push(b'\n');
        }
        // Lignes entières seulement : une lettre accentuée peut être coupée entre deux morceaux.
        while let Some(i) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=i).collect();
            a.line(&String::from_utf8_lossy(&line), &|k, s| show(k, s)).map_err(ReadError::Service)?;
        }
        if end {
            // Réponse terminée sans un seul morceau lisible : ce n'est pas (ou plus) un service d'IA.
            if !a.heard && !a.done {
                return Err(ReadError::NotAi);
            }
            return Ok(a.finish());
        }
    }
}

pub(super) enum ReadError {
    Silent,
    NotAi,
    Service(String),
}
