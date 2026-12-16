//! L'IA qui consulte le projet elle-même : traduction des outils pour chaque service (faux serveur), documentation de
//! Typst hors ligne, image d'une page, et fichiers que l'utilisateur n'a pas permis de lire.
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use typhive_core::ai::*;
use typhive_core::engine::{CompileRequest, Engine};
use typhive_core::typst_docs::lookup;

/// Faux service : répond dans l'ordre, note le corps de chaque demande.
fn serve(responses: Vec<(u16, Value)>) -> (String, Arc<Mutex<Vec<Value>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let log = Arc::new(Mutex::new(vec![]));
    let l2 = log.clone();
    std::thread::spawn(move || {
        for (status, body) in responses {
            let Ok((mut s, _)) = listener.accept() else { return };
            let (mut buf, mut tmp) = (vec![], [0u8; 8192]);
            let end = loop {
                let n = s.read(&mut tmp).unwrap();
                buf.extend_from_slice(&tmp[..n]);
                if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break p + 4; }
                assert!(n > 0, "demande coupée");
            };
            let head = String::from_utf8_lossy(&buf[..end]).to_lowercase();
            let len: usize = head.lines().find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse().unwrap())).unwrap_or(0);
            while buf.len() < end + len {
                let n = s.read(&mut tmp).unwrap();
                if n == 0 { break; }
                buf.extend_from_slice(&tmp[..n]);
            }
            l2.lock().unwrap().push(serde_json::from_slice(&buf[end..]).unwrap());
            let body = body.to_string();
            let _ = write!(s, "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
        }
    });
    (url, log)
}

fn tools() -> Vec<ToolSpec> {
    serde_json::from_value(json!([{ "name": "read_file", "description": "Lire", "parameters": { "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] } }])).unwrap()
}
fn user(s: &str) -> AgentMsg {
    AgentMsg { role: "user".into(), content: s.into(), ..Default::default() }
}
fn result(id: &str, s: &str) -> AgentMsg {
    AgentMsg { role: "tool".into(), call_id: id.into(), name: "read_file".into(), content: s.into(), ..Default::default() }
}

/// Deux étapes contre le faux service : l'IA demande deux lectures, reçoit les résultats (dont un échec) et une image.
async fn two_steps(kind: Kind, first: Value, second: Value) -> (AgentStep, AgentStep, Vec<Value>) {
    let (url, log) = serve(vec![(200, first), (200, second)]);
    let mut msgs = vec![user("Que dit intro ?")];
    let a = step(kind, Some(&url), "m", Some("k"), "SYS", &msgs, &tools(), &[]).await.unwrap();
    msgs.push(AgentMsg { role: "assistant".into(), content: a.text.clone(), raw: Some(a.raw.clone()), ..Default::default() });
    msgs.push(result(&a.calls[0].id, "= Intro"));
    msgs.push(result(&a.calls[1].id, "erreur : fichier introuvable"));
    msgs.push(AgentMsg { images: vec!["QUJD".into()], ..user("Image de la page.") });
    let b = step(kind, Some(&url), "m", Some("k"), "SYS", &msgs, &tools(), &[]).await.unwrap();
    let l = log.lock().unwrap().clone();
    (a, b, l)
}

#[tokio::test]
async fn each_step_asks_for_less_thinking_and_works_without_the_setting() {
    let ok = json!({ "candidates": [{ "content": { "parts": [{ "text": "ok" }] } }] });
    let no = json!({ "error": { "code": 400, "message": "Thinking level is not supported for this model." } });
    let (url, log) = serve(vec![(200, ok.clone()), (200, ok.clone()), (400, no), (200, ok)]);
    let msgs = [user("?")];
    // Réponse rapide insuffisante : l'étape suivante garde la réflexion habituelle du modèle.
    step_with(Kind::Gemini, Some(&url), "etapes", Some("k"), "S", &msgs, &tools(), &[], true).await.unwrap();
    for _ in 0..2 {
        assert_eq!(step(Kind::Gemini, Some(&url), "etapes", Some("k"), "S", &msgs, &tools(), &[]).await.unwrap().text, "ok");
    }
    let with: Vec<bool> = log.lock().unwrap().iter().map(|r| r.to_string().contains("thinkingLevel")).collect();
    assert_eq!(with, [false, true, true, false]);
}

#[tokio::test]
async fn gemini_that_refuses_minimal_thinking_gets_low_not_full() {
    let ok = json!({ "candidates": [{ "content": { "parts": [{ "text": "ok" }] } }] });
    let no = json!({ "error": { "code": 400, "message": "Thinking level MINIMAL is not supported for this model. Please retry with other thinking level." } });
    let (url, log) = serve(vec![(400, no.clone()), (200, ok.clone()), (200, ok.clone()), (400, no.clone()), (400, no), (200, ok)]);
    let msgs = [user("?")];
    for m in ["flash-a", "flash-a", "flash-b"] {
        assert_eq!(step(Kind::Gemini, Some(&url), m, Some("k"), "S", &msgs, &tools(), &[]).await.unwrap().text, "ok");
    }
    let levels: Vec<Value> = log.lock().unwrap().iter().map(|r| r["generationConfig"]["thinkingConfig"]["thinkingLevel"].clone()).collect();
    // Retenu pour la suite ; si « low » est refusé aussi, la demande part sans réglage.
    assert_eq!(levels, [json!("minimal"), json!("low"), json!("low"), json!("minimal"), json!("low"), Value::Null]);
}

#[tokio::test]
async fn claude_tool_use_round_trip() {
    let content = json!([
        { "type": "thinking", "thinking": "", "signature": "SIG" },
        { "type": "text", "text": "Je regarde." },
        { "type": "tool_use", "id": "t1", "name": "read_file", "input": { "path": "intro.typ" } },
        { "type": "tool_use", "id": "t2", "name": "read_file", "input": { "path": "x.typ" } }
    ]);
    let (a, b, log) = two_steps(
        Kind::Claude,
        json!({ "content": content, "stop_reason": "tool_use", "usage": { "input_tokens": 10, "cache_read_input_tokens": 90, "output_tokens": 5 } }),
        json!({ "content": [{ "type": "text", "text": "Fini." }], "stop_reason": "end_turn" }),
    )
    .await;
    assert_eq!((a.text.as_str(), a.calls.len(), a.tokens), ("Je regarde.", 2, 105));
    assert_eq!(a.calls[0], ToolCall { id: "t1".into(), name: "read_file".into(), args: json!({ "path": "intro.typ" }), bad: None });
    assert_eq!((b.text.as_str(), b.calls.len()), ("Fini.", 0));
    assert_eq!(log[0]["tools"][0]["input_schema"]["required"][0], "path");
    assert!(log[0].get("tool_choice").is_none(), "jamais imposé : certains modèles le refusent");
    assert_eq!(log[0]["fallbacks"], "default");
    let m = log[1]["messages"].as_array().unwrap();
    assert_eq!(m[1]["content"], content, "la réponse est renvoyée telle quelle, réflexion signée comprise");
    assert_eq!(m[2]["content"].as_array().unwrap().len(), 2, "les deux résultats dans un seul message");
    assert_eq!(m[2]["content"][0], json!({ "type": "tool_result", "tool_use_id": "t1", "content": "= Intro" }));
    assert_eq!(m[2]["content"][1]["is_error"], true);
    assert_eq!(m[3]["content"][0]["source"]["data"], "QUJD");
    assert_eq!(m.len(), 4);
}

#[tokio::test]
async fn gemini_tool_round_trip_keeps_the_signature() {
    let parts = json!([
        { "functionCall": { "name": "read_file", "args": { "path": "intro.typ" } }, "thoughtSignature": "SIG" },
        { "functionCall": { "id": "g2", "name": "read_file", "args": { "path": "x.typ" } } }
    ]);
    let (a, b, log) = two_steps(
        Kind::Gemini,
        json!({ "candidates": [{ "content": { "parts": parts }, "finishReason": "STOP" }], "usageMetadata": { "totalTokenCount": 42 } }),
        json!({ "candidates": [{ "content": { "parts": [{ "text": "réflexion", "thought": true }, { "text": "Fini." }] } }] }),
    )
    .await;
    assert_eq!((a.calls.len(), a.tokens, a.calls[1].id.as_str()), (2, 42, "g2"));
    assert_eq!(b.text, "Fini.", "la réflexion n'est pas affichée");
    assert_eq!(log[0]["tools"][0]["functionDeclarations"][0]["name"], "read_file");
    let c = log[1]["contents"].as_array().unwrap();
    assert_eq!(c[1], json!({ "role": "model", "parts": parts }));
    assert_eq!(c[2]["parts"][0]["functionResponse"], json!({ "name": "read_file", "response": { "result": "= Intro" } }));
    assert_eq!(c[2]["parts"][1]["functionResponse"]["id"], "g2");
    assert_eq!(c[3]["parts"][0]["inlineData"], json!({ "mimeType": "image/png", "data": "QUJD" }));
}

#[tokio::test]
async fn openai_compatible_tool_round_trip() {
    let (a, b, log) = two_steps(
        Kind::Openai,
        json!({ "choices": [{ "finish_reason": "tool_calls", "message": { "role": "assistant", "content": null, "reasoning_content": "hmm", "refusal": null, "tool_calls": [
            { "id": "c1", "type": "function", "function": { "name": "read_file", "arguments": "{\"path\":\"intro.typ\"}" } },
            { "function": { "name": "read_file", "arguments": "{pas du json" } }
        ] } }], "usage": { "prompt_tokens": 7, "completion_tokens": 3 } }),
        json!({ "choices": [{ "finish_reason": "length", "message": { "role": "assistant", "content": "Coup" } }] }),
    )
    .await;
    assert_eq!((a.text.as_str(), a.tokens, a.cut), ("", 10, false));
    assert_eq!(a.calls[0].args, json!({ "path": "intro.typ" }));
    assert!(a.calls[1].bad.as_deref().unwrap().contains("illisibles") && !a.calls[1].id.is_empty());
    assert!(b.cut);
    assert_eq!(log[0]["tools"][0]["type"], "function");
    let m = log[1]["messages"].as_array().unwrap();
    assert_eq!((m[0]["role"].as_str(), m[0]["content"].as_str()), (Some("system"), Some("SYS")));
    assert_eq!(m[2]["reasoning_content"], "hmm");
    assert!(m[2].get("refusal").is_none());
    assert_eq!(m[3], json!({ "role": "tool", "tool_call_id": "c1", "content": "= Intro" }));
    assert_eq!(m[4]["tool_call_id"], m[2]["tool_calls"][1]["id"]);
    assert!(m[5]["content"].to_string().contains("data:image/png;base64,QUJD"));
}

#[tokio::test]
async fn ollama_tool_round_trip() {
    let call = |p: &str| json!({ "function": { "name": "read_file", "arguments": { "path": p } } });
    let (a, b, log) = two_steps(
        Kind::Ollama,
        json!({ "message": { "role": "assistant", "content": "", "tool_calls": [call("intro.typ"), call("x.typ")] }, "done_reason": "stop", "prompt_eval_count": 4, "eval_count": 2 }),
        json!({ "message": { "role": "assistant", "content": "Fini." } }),
    )
    .await;
    assert_eq!((a.calls.len(), a.tokens, b.text.as_str()), (2, 6, "Fini."));
    assert!(log[0]["options"]["num_ctx"].as_u64().unwrap() >= 16_000);
    let m = log[1]["messages"].as_array().unwrap();
    assert_eq!(m[2]["tool_calls"][0]["function"]["arguments"], json!({ "path": "intro.typ" }), "un objet, pas du texte");
    assert_eq!(m[3], json!({ "role": "tool", "tool_name": "read_file", "content": "= Intro" }));
    assert_eq!(m[5]["images"], json!(["QUJD"]));
}

#[test]
fn claude_drops_what_a_replaced_model_had_started() {
    let s = parse_step(Kind::Claude, &json!({ "stop_reason": "tool_use", "content": [
        { "type": "thinking", "thinking": "", "signature": "A" }, { "type": "text", "text": "Début. " },
        { "type": "tool_use", "id": "old", "name": "read_file", "input": {} },
        { "type": "fallback" }, { "type": "text", "text": "Suite." }, { "type": "tool_use", "id": "new", "name": "read_file", "input": {} }
    ] }))
    .unwrap();
    assert_eq!(s.calls.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["new"]);
    assert_eq!(s.text, "Début. Suite.");
    assert_eq!(s.raw.as_array().unwrap().len(), 4);
    assert!(parse_step(Kind::Claude, &json!({ "stop_reason": "refusal", "content": [] })).is_err());
}

#[tokio::test]
async fn empty_answer_is_not_an_error_and_refused_tools_are_reported() {
    let (url, _) = serve(vec![(200, json!({ "message": { "content": "" } })), (400, json!({ "error": "gemma does not support tools" }))]);
    let s = step(Kind::Ollama, Some(&url), "m", None, "S", &[user("?")], &tools(), &[]).await.unwrap();
    assert!(s.text.is_empty() && s.calls.is_empty());
    let e = step(Kind::Ollama, Some(&url), "m", None, "S", &[user("?")], &tools(), &[]).await.unwrap_err().to_string();
    assert!(e.contains("HTTP 400") && e.contains("does not support tools"), "{e}");
    // Sans clé : refusé avant tout envoi, comme pour une question simple.
    assert!(step(Kind::Claude, Some(&url), "m", None, "S", &[user("?")], &tools(), &[]).await.is_err());
}

#[test]
fn documentation_is_available_offline() {
    let table = lookup("#table()").unwrap();
    assert!(table.starts_with("# table (Table)") && table.contains("- columns:") && table.contains("table.cell"), "{table}");
    for (q, has) in [("table.cell", "colspan"), ("image", "- width:"), ("math.cases", "cases"), ("cases", "# math.cases"), ("calc.max", "max"), ("array.map", "map"), ("figure", "caption")] {
        let d = lookup(q).unwrap_or_else(|| panic!("{q} absent"));
        assert!(d.contains(has), "{q} : {d}");
    }
    // Recherche par mots : la bonne fonction arrive en tête.
    let d = lookup("page break").unwrap();
    assert!(d.contains("- pagebreak"), "{d}");
    assert!(lookup("zzzqqqxxx").is_none() && lookup("  ").is_none());
    assert!(lookup("text").unwrap().chars().count() < 30_000);
}

#[test]
fn page_image_shows_a_proposal_without_touching_the_files() {
    use base64::Engine as _;
    let d = tempfile::tempdir().unwrap();
    let main = "#set page(width: 200pt, height: 100pt)\nUn\n#pagebreak()\nDeux";
    std::fs::write(d.path().join("main.typ"), main).unwrap();
    let e = Engine::new();
    let req = |o: &[(&str, &str)]| CompileRequest { root: d.path().to_string_lossy().into(), main: "main.typ".into(), overlay: o.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() };
    let (a, total) = e.page_image(&req(&[]), 1).unwrap();
    assert_eq!(total, 2);
    let png = base64::engine::general_purpose::STANDARD.decode(&a).unwrap();
    assert!(png.starts_with(b"\x89PNG"));
    // Largeur dans l'en-tête PNG : lisible, mais jamais énorme.
    let w = u32::from_be_bytes(png[16..20].try_into().unwrap());
    assert!((600..=1300).contains(&w), "{w}");
    let (b, _) = e.page_image(&req(&[("main.typ", &main.replace("Un", "#rect(width: 100%)"))]), 1).unwrap();
    assert_ne!(a, b);
    assert_eq!(std::fs::read_to_string(d.path().join("main.typ")).unwrap(), main);
    assert!(e.page_image(&req(&[]), 9).unwrap_err().to_string().contains("2 page(s)"));
    let err = e.page_image(&req(&[("main.typ", "#inconnu")]), 1).unwrap_err().to_string();
    assert!(err.contains("main.typ:1") && err.contains("inconnu"), "{err}");
}

#[test]
fn only_allowed_files_are_given_and_the_rest_is_listed() {
    let d = tempfile::tempdir().unwrap();
    for (f, t) in [("main.typ", "= Main ouvert"), ("intro.typ", "= Intro permise"), ("secret.typ", "= Rien à voir"), ("logo.png", "x")] {
        std::fs::write(d.path().join(f), t).unwrap();
    }
    let w = Where { mentioned: vec!["main.typ".into(), "secret.typ".into()], main: Some("main.typ".into()), active: Some("main.typ".into()), ..Default::default() };
    let readable = vec!["main.typ".to_string(), "intro.typ".to_string()];
    let unsaved = HashMap::from([("main.typ".to_string(), "= Pas encore enregistré".to_string())]);
    let s = build_agent_system(d.path(), "fr", &w, &readable, &unsaved);
    assert!(s.contains("===== main.typ =====\n= Pas encore enregistré"), "{s}");
    assert!(!s.contains("Intro permise") && !s.contains("Rien à voir"), "seulement nommés : économie de jetons");
    assert!(s.contains("read_file si la demande les concerne : intro.typ"), "{s}");
    assert!(s.contains("n'a PAS encore permis de lire") && s.contains(": secret.typ"), "{s}");
    assert!(s.contains("logo.png") && s.contains("propose_changes"));
    assert!(!s.contains("<<<<<<<"), "pas l'ancienne façon d'écrire les modifications");
    // L'ancien mode garde ses blocs.
    assert!(build_system(Some(d.path()), "fr", Scope::File, &w, &HashMap::new()).contains("<<<<<<<"));
}
