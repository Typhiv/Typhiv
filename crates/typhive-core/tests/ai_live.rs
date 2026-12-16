//! Réponse de l'IA au fil de l'eau, et PDF envoyé en images aux services qui ne lisent pas les PDF. Faux serveurs seulement.
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use typhive_core::ai::*;

type Seen = Arc<Mutex<Vec<(&'static str, String)>>>;
type Log = Arc<Mutex<Vec<(String, Value)>>>;

/// Faux service : (code, type de contenu, morceaux). Les morceaux partent un par un ; la connexion est ensuite fermée.
fn serve(replies: Vec<(u16, &'static str, Vec<Vec<u8>>)>) -> (String, Log) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let log: Log = Default::default();
    let l2 = log.clone();
    std::thread::spawn(move || {
        for (status, mime, parts) in replies {
            let Ok((mut s, _)) = listener.accept() else { return };
            let (mut buf, mut tmp) = (vec![], [0u8; 65536]);
            let end = loop {
                let n = s.read(&mut tmp).unwrap();
                buf.extend_from_slice(&tmp[..n]);
                if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break p + 4; }
                assert!(n > 0);
            };
            let head = String::from_utf8_lossy(&buf[..end]).to_string();
            let len: usize = head.to_lowercase().lines().find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse().unwrap())).unwrap();
            while buf.len() < end + len {
                let n = s.read(&mut tmp).unwrap();
                buf.extend_from_slice(&tmp[..n]);
            }
            l2.lock().unwrap().push((head.split(' ').nth(1).unwrap().to_string(), serde_json::from_slice(&buf[end..]).unwrap()));
            write!(s, "HTTP/1.1 {status} X\r\ncontent-type: {mime}\r\nconnection: close\r\n\r\n").unwrap();
            for p in parts {
                let _ = s.write_all(&p);
                let _ = s.flush();
                std::thread::sleep(std::time::Duration::from_millis(3));
            }
        }
    });
    (url, log)
}

fn sse(events: &[Value]) -> Vec<u8> {
    events.iter().map(|e| format!("event: x\ndata: {e}\n\n")).collect::<String>().into_bytes()
}
/// Coupé n'importe où, même au milieu d'une lettre accentuée.
fn cut(bytes: Vec<u8>) -> Vec<Vec<u8>> {
    bytes.chunks(7).map(<[u8]>::to_vec).collect()
}
fn watch() -> (Watcher, Seen) {
    let seen: Seen = Default::default();
    let s2 = seen.clone();
    (Arc::new(move |k, t: &str| s2.lock().unwrap().push((k, t.to_string()))), seen)
}
fn all(seen: &Seen, kind: &str) -> String {
    seen.lock().unwrap().iter().filter(|(k, _)| *k == kind).map(|(_, t)| t.as_str()).collect()
}
fn ask() -> Vec<ChatMsg> {
    vec![ChatMsg { role: "user".into(), content: "Bonjour".into(), files: vec![] }]
}

/// La même réponse (réflexion, texte, outil), au fil de l'eau, pour chaque service.
fn streams() -> Vec<(Kind, &'static str, Vec<u8>)> {
    let o = |d: Value| json!({ "choices": [{ "index": 0, "delta": d }] });
    let g = |p: Value| json!({ "candidates": [{ "content": { "role": "model", "parts": [p] } }] });
    let ollama = [
        json!({ "message": { "role": "assistant", "content": "", "thinking": "Réflé" } }),
        json!({ "message": { "role": "assistant", "content": "", "thinking": "chis" } }),
        json!({ "message": { "role": "assistant", "content": "Été " } }),
        json!({ "message": { "role": "assistant", "content": "là." } }),
        json!({ "message": { "role": "assistant", "content": "", "tool_calls": [{ "function": { "name": "read_file", "arguments": { "path": "é.typ" } } }] } }),
        json!({ "message": { "role": "assistant", "content": "" }, "done": true, "done_reason": "stop", "prompt_eval_count": 10, "eval_count": 5 }),
    ];
    let mut openai = sse(&[
        o(json!({ "role": "assistant", "content": "", "reasoning_content": "Réflé", "reasoning": "Réflé" })),
        o(json!({ "reasoning_content": "chis", "reasoning": "chis" })),
        o(json!({ "content": "Été " })),
        o(json!({ "content": "là." })),
        o(json!({ "tool_calls": [{ "index": 0, "id": "c1", "type": "function", "function": { "name": "read_file", "arguments": "" } }] })),
        o(json!({ "tool_calls": [{ "index": 0, "function": { "arguments": "{\"path\":" } }] })),
        o(json!({ "tool_calls": [{ "index": 0, "function": { "arguments": "\"é.typ\"}" } }] })),
        json!({ "choices": [{ "index": 0, "delta": {}, "finish_reason": "tool_calls" }] }),
        json!({ "choices": [], "usage": { "prompt_tokens": 10, "completion_tokens": 5 } }),
    ]);
    openai.extend(b"data: [DONE]\n\n");
    let block = |i: u32, b: Value, ds: Vec<Value>| {
        let mut v = vec![json!({ "type": "content_block_start", "index": i, "content_block": b })];
        v.extend(ds.into_iter().map(|d| json!({ "type": "content_block_delta", "index": i, "delta": d })));
        v.push(json!({ "type": "content_block_stop", "index": i }));
        v
    };
    let mut claude = vec![json!({ "type": "message_start", "message": { "role": "assistant", "content": [], "usage": { "input_tokens": 10, "output_tokens": 1 } } })];
    claude.extend(block(0, json!({ "type": "thinking", "thinking": "", "signature": "" }), vec![json!({ "type": "thinking_delta", "thinking": "Réflé" }), json!({ "type": "thinking_delta", "thinking": "chis" }), json!({ "type": "signature_delta", "signature": "SIG" })]));
    claude.push(json!({ "type": "ping" }));
    claude.extend(block(1, json!({ "type": "text", "text": "" }), vec![json!({ "type": "text_delta", "text": "Été " }), json!({ "type": "text_delta", "text": "là." })]));
    claude.extend(block(2, json!({ "type": "tool_use", "id": "c1", "name": "read_file", "input": {} }), vec![json!({ "type": "input_json_delta", "partial_json": "{\"path\":" }), json!({ "type": "input_json_delta", "partial_json": "\"é.typ\"}" })]));
    claude.push(json!({ "type": "message_delta", "delta": { "stop_reason": "tool_use" }, "usage": { "output_tokens": 5 } }));
    claude.push(json!({ "type": "message_stop" }));
    let mut last = g(json!({ "functionCall": { "id": "c1", "name": "read_file", "args": { "path": "é.typ" } }, "thoughtSignature": "SIG" }));
    last["candidates"][0]["finishReason"] = json!("STOP");
    last["usageMetadata"] = json!({ "totalTokenCount": 15 });
    vec![
        (Kind::Openai, "text/event-stream", openai),
        (Kind::Ollama, "application/x-ndjson", ollama.iter().map(|l| format!("{l}\n")).collect::<String>().into_bytes()),
        (Kind::Claude, "text/event-stream; charset=utf-8", sse(&claude)),
        (Kind::Gemini, "text/event-stream", sse(&[g(json!({ "text": "Réfléchis", "thought": true })), g(json!({ "text": "Été " })), g(json!({ "text": "là." })), last])),
    ]
}

#[tokio::test]
async fn every_service_is_shown_live_and_read_like_before() {
    for (kind, mime, bytes) in streams() {
        let (url, log) = serve(vec![(200, mime, cut(bytes))]);
        let (show, seen) = watch();
        let msgs = [AgentMsg { role: "user".into(), content: "Lis".into(), ..Default::default() }];
        let r = watched(show, step(kind, Some(&url), "m", Some("k"), "SYS", &msgs, &[], &[])).await.unwrap();
        assert_eq!((r.text.as_str(), r.tokens, r.cut), ("Été là.", 15, false), "{kind:?}");
        assert_eq!(r.calls.len(), 1, "{kind:?}");
        assert_eq!((r.calls[0].name.as_str(), &r.calls[0].args, &r.calls[0].bad), ("read_file", &json!({ "path": "é.typ" }), &None), "{kind:?}");
        assert_eq!((all(&seen, "thought").as_str(), all(&seen, "text").as_str()), ("Réfléchis", "Été là."), "{kind:?}");
        assert_eq!(serde_json::from_str::<Value>(&all(&seen, "code")).unwrap(), json!({ "path": "é.typ" }), "{kind:?}");
        assert_eq!(seen.lock().unwrap()[0].0, "start");
        let (path, body) = log.lock().unwrap()[0].clone();
        if kind == Kind::Gemini { assert_eq!(path, "/models/m:streamGenerateContent?alt=sse"); } else { assert_eq!(body["stream"], true, "{kind:?}"); }
        // Ce qu'on rend au service à l'étape suivante reste propre (signatures gardées, rien d'ajouté).
        let raw = r.raw.to_string();
        assert!(!raw.contains("partial") && !raw.contains("\"index\""), "{raw}");
        if matches!(kind, Kind::Claude | Kind::Gemini) { assert!(raw.contains("SIG"), "{raw}"); }
    }
}

#[tokio::test]
async fn several_tools_are_not_mixed_up() {
    let o = |t: Value| json!({ "choices": [{ "delta": { "tool_calls": t } }] });
    let call = |i: Option<u32>, id: &str, args: &str| { let mut v = json!({ "id": id, "function": { "name": "f", "arguments": args } }); if let Some(i) = i { v["index"] = json!(i); } v };
    for events in [
        vec![o(json!([call(Some(0), "a", "{\"n\":"), call(Some(1), "b", "{\"n\":")])), o(json!([{ "index": 1, "function": { "arguments": "2}" } }])), o(json!([{ "index": 0, "function": { "arguments": "1}" } }]))],
        // Sans numéro : des outils entiers, l'un après l'autre.
        vec![o(json!([call(None, "a", "{\"n\":1}")])), o(json!([call(None, "b", "{\"n\":2}")]))],
    ] {
        let mut a = Assembly::new(Kind::Openai);
        for e in &events { a.line(&format!("data: {e}"), &|_, _| {}).unwrap(); }
        a.line("data: [DONE]", &|_, _| {}).unwrap();
        let s = parse_step(Kind::Openai, &a.finish().unwrap()).unwrap();
        assert_eq!(s.calls.iter().map(|c| (c.id.as_str(), c.args["n"].as_u64())).collect::<Vec<_>>(), [("a", Some(1)), ("b", Some(2))]);
    }
}

#[tokio::test]
async fn a_broken_or_refused_stream_never_gives_half_an_answer() {
    let part = |s: &str| sse(&[json!({ "choices": [{ "delta": { "content": s } }] })]);
    let end = |s: &str| { let mut b = part(s); b.extend(b"data: [DONE]\n\n"); b };
    let ev = "text/event-stream";
    // Connexion coupée : réessayée ; l'affichage repart de zéro (« start »).
    let (url, _) = serve(vec![(200, ev, vec![part("Moit")]), (200, ev, vec![end("Entière")])]);
    let (show, seen) = watch();
    let wait = [std::time::Duration::from_millis(1)];
    assert_eq!(watched(show, chat_with(Kind::Openai, Some(&url), "m", None, "", &ask(), &wait)).await.unwrap(), "Entière");
    assert_eq!(seen.lock().unwrap().iter().map(|x| x.0).collect::<Vec<_>>(), ["start", "text", "start", "text"]);
    let (url, _) = serve(vec![(200, ev, vec![part("Moit")])]);
    let e = watched(watch().0, chat_with(Kind::Openai, Some(&url), "m", None, "", &ask(), &[])).await.unwrap_err().to_string();
    assert!(e.contains("arrêtée en route"), "{e}");
    // Panne annoncée au milieu.
    let (url, _) = serve(vec![(200, ev, vec![sse(&[json!({ "type": "error", "error": { "type": "overloaded_error", "message": "Overloaded" } })])])]);
    let e = watched(watch().0, chat_with(Kind::Claude, Some(&url), "m", Some("k"), "", &ask(), &[])).await.unwrap_err().to_string();
    assert!(e.contains("surchargé") && e.contains("Overloaded"), "{e}");
    // Service qui ne sait pas le faire : redemandé d'un bloc, une seule fois pour toutes.
    let whole = || br#"{"choices":[{"message":{"content":"Bloc"},"finish_reason":"stop"}]}"#.to_vec();
    let json = "application/json";
    let (url, log) = serve(vec![(400, json, vec![br#"{"error":{"message":"stream is not supported"}}"#.to_vec()]), (200, json, vec![whole()]), (200, json, vec![whole()])]);
    for _ in 0..2 { assert_eq!(watched(watch().0, chat_with(Kind::Openai, Some(&url), "m", None, "", &ask(), &[])).await.unwrap(), "Bloc"); }
    assert_eq!(log.lock().unwrap().iter().map(|(_, b)| b["stream"] == true).collect::<Vec<_>>(), [true, false, false]);
    // Service qui répond d'un bloc quand même ; et réponse coupée par le service.
    let (url, _) = serve(vec![(200, "application/json; charset=utf-8", vec![whole()])]);
    assert_eq!(watched(watch().0, chat_with(Kind::Openai, Some(&url), "m", None, "", &ask(), &[])).await.unwrap(), "Bloc");
    let (url, _) = serve(vec![(200, ev, vec![sse(&[json!({ "choices": [{ "delta": { "content": "Long" }, "finish_reason": "length" }] })])])]);
    assert_eq!(watched(watch().0, chat_with(Kind::Openai, Some(&url), "m", None, "", &ask(), &[])).await.unwrap(), format!("Long{CUT_MARK}"));
}

#[tokio::test]
async fn a_closed_service_that_still_says_ok_is_named() {
    let (url, log) = serve(vec![(200, "text/plain", vec![b"OK".to_vec()])]);
    let (w, _) = watch();
    let e = watched(w, chat(Kind::Openai, Some(&url), "m", Some("k"), "s", &ask())).await.unwrap_err().to_string();
    assert_eq!(e, NOT_AI);
    assert_eq!(log.lock().unwrap().len(), 1, "redemander ne servirait à rien");
}

#[tokio::test]
async fn safety_filter_is_explained_and_not_asked_twice() {
    let no = || (422, "application/json", vec![br#"{"detail":"input rejected by content safety screening"}"#.to_vec()]);
    let (url, log) = serve(vec![no(), no()]);
    let e = chat_quick(Kind::Openai, Some(&url), "m", None, "", &ask(), &[]).await.unwrap_err().to_string();
    assert!(e.starts_with("Le filtre de sécurité de ce service a refusé la demande.") && e.contains("HTTP 422"), "{e}");
    assert_eq!(log.lock().unwrap().len(), 1, "la même demande renvoyée serait refusée pareil");
    assert!(explain_status(400, r#"{"message":"This model does not support image input"}"#).starts_with("Ce modèle ne sait pas lire les images"));
    assert!(explain_status(400, "{}").starts_with("Le service d'IA n'a pas compris"));
}

/// Vrai PDF fabriqué par Typst.
fn pdf(dir: &std::path::Path, name: &str, pages: usize) -> String {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), (1..=pages).map(|n| format!("= Page {n}\n")).collect::<Vec<_>>().join("#pagebreak()\n")).unwrap();
    let world = typhive_core::world::ProjectWorld::new(d.path(), "main.typ", Default::default()).unwrap();
    let doc = typst::compile(&world).output.unwrap();
    let path = dir.join(name);
    std::fs::write(&path, typst_pdf::pdf(&doc, &Default::default()).unwrap()).unwrap();
    path.to_string_lossy().to_string()
}

#[tokio::test]
async fn a_pdf_is_sent_as_pictures_to_services_that_cannot_read_it() {
    let d = tempfile::tempdir().unwrap();
    let file = pdf(d.path(), "Énoncé \"labo\" #4.pdf".replace('"', "'").as_str(), 3);
    let q = vec![ChatMsg { role: "user".into(), content: "Lis".into(), files: vec![file.clone()] }];
    let ok = || (200, "application/json", vec![br#"{"choices":[{"message":{"content":"Vu"}}]}"#.to_vec()]);
    let (url, log) = serve(vec![ok(), ok()]);
    assert_eq!(chat_with(Kind::Openai, Some(&url), "m", None, "", &q, &[]).await.unwrap(), "Vu");
    let msgs = [AgentMsg { role: "user".into(), content: "Lis".into(), files: vec![file.clone()], ..Default::default() }];
    step(Kind::Openai, Some(&url), "m", None, "", &msgs, &[], &[]).await.unwrap();
    for (_, body) in log.lock().unwrap().iter() {
        let parts = body["messages"][1]["content"].as_array().unwrap();
        assert!(parts[0]["text"].as_str().unwrap().contains("joint sous forme d'images : pages 1 à 3, dans l'ordre."), "{}", parts[0]);
        assert_eq!(parts.len(), 4);
        for p in &parts[1..] {
            assert_eq!(p["type"], "image_url");
            let (mime, data) = p["image_url"]["url"].as_str().unwrap().split_once(";base64,").unwrap();
            assert!(["data:image/png", "data:image/jpeg"].contains(&mime));
            use base64::Engine as _;
            let img = image::load_from_memory(&base64::engine::general_purpose::STANDARD.decode(data).unwrap()).unwrap().to_rgb8();
            assert!(img.height() >= 1390, "assez fin pour lire le texte : {}", img.height());
            assert!(img.pixels().any(|p| p.0[0] < 80) && img.get_pixel(2, 2).0[0] > 240, "du texte foncé sur fond blanc");
        }
        assert_ne!(parts[1], parts[2], "ce sont bien des pages différentes");
    }
    // Gemini, Claude et OpenAI lisent les PDF : envoyés tels quels.
    for (k, b) in [(Kind::Gemini, None), (Kind::Claude, None), (Kind::Openai, Some("https://api.openai.com/v1"))] {
        let (a, note) = attachments_for(k, b, &[file.clone()]).unwrap();
        assert_eq!((a.len(), a[0].mime, note.as_str()), (1, "application/pdf", ""));
    }
    assert!(!reads_pdf(Kind::Openai, Some("https://integrate.api.nvidia.com/v1")));
}

#[test]
fn long_or_unreadable_pdf_is_said_clearly() {
    let d = tempfile::tempdir().unwrap();
    let (pages, note) = pdf_pages(&pdf(d.path(), "long.pdf", 21), true).unwrap();
    assert_eq!(pages.len(), 20);
    assert!(note.contains("pages 1 à 20") && note.contains("Les pages 21 à 21 ne sont PAS jointes"), "{note}");
    let (pages, note) = pdf_pages(&pdf(d.path(), "juste.pdf", 20), true).unwrap();
    assert!(pages.len() == 20 && !note.contains("PAS"), "{note}");
    let bad = d.path().join("bad.pdf");
    std::fs::write(&bad, b"%PDF-1.7 rien").unwrap();
    let e = pdf_pages(&bad.to_string_lossy(), true).unwrap_err().to_string();
    assert!(e.starts_with("Ce PDF ne peut pas être ouvert") && e.contains("bad.pdf"), "{e}");
}

/// PDF d'une page A4 écrit à la main, avec un carré rouge dessiné par un commentaire, des notes, un lien et une note cachée.
fn commented_pdf() -> Vec<u8> {
    let utf16: String = "Été : à revoir".encode_utf16().map(|u| format!("{u:04X}")).collect();
    let red = "1 0 0 rg 0 0 100 100 re f";
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >> >> /Contents 10 0 R /Annots [4 0 R 5 0 R 6 0 R 7 0 R 9 0 R 11 0 R] >>".into(),
        "<< /Type /Annot /Subtype /Square /Rect [100 700 200 800] /Contents (Figure 2 : axe manquant) /T (Prof) /AP << /N 8 0 R >> >>".into(),
        format!("<< /Type /Annot /Subtype /Highlight /Rect [100 50 200 60] /Contents <FEFF{utf16}> >>"),
        "<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /Contents (LIEN) >>".into(),
        "<< /Type /Annot /Subtype /Text /F 2 /Rect [0 0 9 9] /Contents (CACHE) >>".into(),
        format!("<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Length {} >>\nstream\n{red}\nendstream", red.len()),
        "<< /Type /Annot /Subtype /Highlight /Rect [1 1 9 9] >>".into(),
        // Le mot « rendement » est écrit sans espace avant lui : seulement un trou.
        { let t = "BT /F1 8 Tf 102 52 Td [(Le) -300 (rendement vaut 12)] TJ 0 248 Td (Pertes fer) Tj 60 0 Td (ailleurs) Tj ET"; format!("<< /Length {} >>\nstream\n{t}\nendstream", t.len()) },
        "<< /Type /Annot /Subtype /StrikeOut /Rect [0 0 595 842] /QuadPoints [100 310 150 310 100 298 150 298] >>".into(),
    ];
    let (mut out, mut at) = ("%PDF-1.7\n".to_string(), vec![]);
    for (i, o) in objects.iter().enumerate() {
        at.push(out.len());
        out.push_str(&format!("{} 0 obj\n{o}\nendobj\n", i + 1));
    }
    let start = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for a in at { out.push_str(&format!("{a:010} 00000 n \n")); }
    out.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n", objects.len() + 1));
    out.into_bytes()
}

#[test]
fn comments_written_on_the_pdf_reach_the_ai() {
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("corrigé.pdf");
    std::fs::write(&file, commented_pdf()).unwrap();
    let files = [file.to_string_lossy().to_string()];
    let (pages, note) = attachments_for(Kind::Openai, Some("https://integrate.api.nvidia.com/v1"), &files).unwrap();
    assert!(note.contains("- page 1, en haut (note, Prof) : Figure 2 : axe manquant\n- page 1, en bas (surlignage) sur « Le rendement vaut 12 » : Été : à revoir\n- page 1, au milieu (texte barré) sur « Pertes fer » : (sans commentaire)\n]"), "{note}");
    assert!(!note.contains("LIEN") && !note.contains("CACHE"), "{note}");
    // Ce que le commentaire dessine est bien sur l'image, au bon endroit.
    use base64::Engine as _;
    let img = image::load_from_memory(&base64::engine::general_purpose::STANDARD.decode(&pages[0].data).unwrap()).unwrap().to_rgb8();
    let k = img.height() as f32 / 842.0;
    let at = |x: f32, y: f32| img.get_pixel((x * k) as u32, ((842.0 - y) * k) as u32).0;
    let (inside, outside) = (at(150.0, 750.0), at(300.0, 400.0));
    assert!(inside[0] > 200 && inside[1] < 60 && outside[1] > 240, "{inside:?} {outside:?}");
    // Gemini et Claude reçoivent le PDF, et le texte des commentaires.
    let (a, note) = attachments_for(Kind::Gemini, None, &files).unwrap();
    assert!(a.len() == 1 && a[0].mime == "application/pdf" && note.contains("axe manquant") && !note.contains("images"), "{note}");
}

#[tokio::test]
async fn a_pdf_refused_as_pictures_is_sent_as_text() {
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("corrigé.pdf");
    std::fs::write(&file, commented_pdf()).unwrap();
    let file = file.to_string_lossy().to_string();
    let msgs = [AgentMsg { role: "user".into(), content: "Corrige".into(), files: vec![file.clone()], ..Default::default() }];
    let no = |code, text: &str| (code, "application/json", vec![json!({ "error": { "message": text } }).to_string().into_bytes()]);
    let ok = || (200, "application/json", vec![br#"{"choices":[{"message":{"content":"Vu"}}]}"#.to_vec()]);
    // Le vrai refus de nemotron-lightning, et celui du filtre avec minimax (16.12.2026).
    let blind = "Received multimodal data but multimodal processing is not enabled. Use --enable-multimodal flag to enable multimodal processing.";
    for (model, code, why) in [("aveugle", 400, blind), ("filtre", 422, "input rejected by content safety screening")] {
        let (url, log) = serve(vec![no(code, why), ok(), ok()]);
        for _ in 0..2 {
            assert_eq!(step(Kind::Openai, Some(&url), model, None, "S", &msgs, &[], &[]).await.unwrap().text, "Vu");
        }
        let log = log.lock().unwrap();
        // Images une seule fois : ensuite, c'est retenu.
        assert_eq!(log.iter().map(|(_, b)| b.to_string().contains("image_url")).collect::<Vec<_>>(), [true, false, false], "{model}");
        let sent = log[1].1["messages"][1]["content"].to_string();
        for s in ["Corrige", "sous forme de TEXTE", "--- page 1 ---", "Le rendement vaut 12", "Figure 2 : axe manquant"] {
            assert!(sent.contains(s), "{s} : {sent}");
        }
        assert!(!sent.contains("CACHE"), "{sent}");
    }
    // Une autre erreur (clé refusée) n'est pas redemandée.
    let (url, log) = serve(vec![no(401, "bad key"), ok()]);
    assert!(chat_with(Kind::Openai, Some(&url), "m", None, "", &[ChatMsg { role: "user".into(), content: "?".into(), files: vec![file] }], &[]).await.is_err());
    assert_eq!(log.lock().unwrap().len(), 1);
}

#[test]
fn text_of_a_real_typst_pdf_is_readable() {
    let d = tempfile::tempdir().unwrap();
    let (none, text) = attachments_as_text(&[pdf(d.path(), "cours.pdf", 3), "C:/x/photo.png".into()]).unwrap();
    assert!(none.is_empty() && text.contains("--- page 1 ---\nPage 1\n--- page 2 ---\nPage 2\n--- page 3 ---\nPage 3"), "{text}");
    assert!(text.contains("Image « photo.png » jointe, mais tu ne peux pas la voir"));
}
