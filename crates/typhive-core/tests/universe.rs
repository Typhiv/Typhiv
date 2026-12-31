use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use typhive_core::universe::*;

/// Small server: a table path → (status, bytes); records the requested paths.
fn serve(routes: HashMap<&'static str, (u16, Vec<u8>)>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/preview", listener.local_addr().unwrap());
    let log = Arc::new(Mutex::new(vec![]));
    let l2 = log.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut s) = stream else { return };
            let mut buf = vec![0u8; 4096];
            let n = s.read(&mut buf).unwrap_or(0);
            let head = String::from_utf8_lossy(&buf[..n]).to_string();
            let path = head.lines().next().unwrap_or("").split(' ').nth(1).unwrap_or("").to_string();
            l2.lock().unwrap().push(path.clone());
            let (status, body) = routes.get(path.as_str()).cloned().unwrap_or((404, b"non".to_vec()));
            let _ = s.write_all(format!("HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes());
            let _ = s.write_all(&body);
        }
    });
    (base, log)
}

fn tar_gz(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut tar = tar::Builder::new(Vec::new());
    for (path, bytes) in entries {
        let mut h = tar::Header::new_gnu();
        h.set_path(path).unwrap();
        h.set_size(bytes.len() as u64);
        h.set_mode(0o644);
        h.set_cksum();
        tar.append(&h, *bytes).unwrap();
    }
    let raw = tar.into_inner().unwrap();
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    gz.write_all(&raw).unwrap();
    gz.finish().unwrap()
}

const INDEX: &str = r#"[
 {"name":"lettre","version":"1.2.0","description":"Une lettre","keywords":["lettre"],"template":{"path":"template","entrypoint":"letter.typ"}},
 {"name":"lettre","version":"1.0.0","description":"ancienne","template":{"path":"template","entrypoint":"letter.typ"}},
 {"name":"outil","version":"0.3.0","description":"sans modèle"}
]"#;

fn webp() -> Vec<u8> {
    let mut v = b"RIFF\x10\x00\x00\x00WEBPVP8 ".to_vec();
    v.extend_from_slice(&[0; 8]);
    v
}

#[tokio::test]
async fn refresh_then_search_cache_then_create_project() {
    let data = tempfile::tempdir().unwrap();
    let pkg = tar_gz(&[("typst.toml", b"[package]"), ("template/letter.typ", "#import \"@preview/lettre:1.2.0\": *\n= Café".as_bytes()), ("template/refs.bib", b"@book{a}")]);
    let mut routes: HashMap<&'static str, (u16, Vec<u8>)> = HashMap::new();
    routes.insert("/preview/index.json", (200, INDEX.as_bytes().to_vec()));
    routes.insert("/preview/thumbnails/lettre-1.2.0-small.webp", (200, webp()));
    routes.insert("/preview/thumbnails/lettre-1.2.0.webp", (200, webp()));
    routes.insert("/preview/lettre-1.2.0.tar.gz", (200, pkg));
    let (base, log) = serve(routes);

    assert!(load(data.path()).stale);
    assert_eq!(refresh(data.path(), &base).await.unwrap(), 1);
    let c = load(data.path());
    assert_eq!(c.items.len(), 1);
    assert_eq!(c.items[0].version, "1.2.0");
    assert!(!c.stale && c.fetched.is_some());

    // previews: small image for the list, large on request; nothing is stored on disk (old folder cleaned up)
    let old = data.path().join("templates").join("universe").join("thumbs");
    std::fs::create_dir_all(&old).unwrap();
    std::fs::write(old.join("vieux.img"), b"x").unwrap();
    let small = thumb(data.path(), &base, "lettre", "1.2.0", false).await.unwrap();
    assert!(small.starts_with("data:image/webp;base64,"));
    let large = thumb(data.path(), &base, "lettre", "1.2.0", true).await.unwrap();
    assert!(large.starts_with("data:image/webp;base64,"));
    assert!(!old.exists(), "les anciennes vignettes sur le disque sont supprimées");
    {
        let log = log.lock().unwrap();
        assert!(log.iter().any(|p| p == "/preview/thumbnails/lettre-1.2.0-small.webp"), "{log:?}");
        assert!(log.iter().any(|p| p == "/preview/thumbnails/lettre-1.2.0.webp"), "{log:?}");
    }
    assert!(thumb(data.path(), &base, "../x", "1.2.0", false).await.is_err());
    assert!(thumb(data.path(), &base, "absent", "1.0.0", false).await.is_err(), "aperçu manquant : erreur, pas de plantage");
    assert_eq!(thumb_url("https://packages.typst.org/preview/", "aatts", "0.2.0", false), "https://packages.typst.org/preview/thumbnails/aatts-0.2.0-small.webp");

    // creation: only the template folder, main file other than main.typ → config
    let parent = tempfile::tempdir().unwrap();
    let root = instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "Ma lettre").await.unwrap();
    assert!(std::fs::read_to_string(root.join("letter.typ")).unwrap().contains("Café"));
    assert!(root.join("refs.bib").is_file() && !root.join("typst.toml").exists());
    assert_eq!(typhive_core::project::main_file(&root).as_deref(), Some("letter.typ"));
    // the folder already exists → refusal, without breaking anything
    assert!(instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "Ma lettre").await.unwrap_err().to_string().contains("existe déjà"));
    // the archive is only downloaded once
    let _ = instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "Autre").await.unwrap();
    assert_eq!(log.lock().unwrap().iter().filter(|p| p.ends_with(".tar.gz")).count(), 1);
    // invalid names / template missing from the catalogue
    assert!(instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "a/b").await.is_err());
    assert!(instantiate(data.path(), &base, "inconnu", "1.0.0", parent.path(), "x").await.unwrap_err().to_string().contains("introuvable"));
}

#[tokio::test]
async fn failures_leave_cache_and_disk_clean() {
    let data = tempfile::tempdir().unwrap();
    let mut routes: HashMap<&'static str, (u16, Vec<u8>)> = HashMap::new();
    routes.insert("/preview/index.json", (200, INDEX.as_bytes().to_vec()));
    routes.insert("/preview/lettre-1.2.0.tar.gz", (200, b"pas une archive".to_vec()));
    let (base, _) = serve(routes);
    refresh(data.path(), &base).await.unwrap();
    let before = std::fs::read_to_string(data.path().join("templates/universe/index.json")).unwrap();

    // a second load that fails (404) does not touch the cache
    let (bad, _) = serve(HashMap::new());
    assert!(refresh(data.path(), &bad).await.is_err());
    assert_eq!(std::fs::read_to_string(data.path().join("templates/universe/index.json")).unwrap(), before);
    // an answer that is not an index
    let mut r2: HashMap<&'static str, (u16, Vec<u8>)> = HashMap::new();
    r2.insert("/preview/index.json", (200, b"<html>captcha</html>".to_vec()));
    let (html, _) = serve(r2);
    assert!(refresh(data.path(), &html).await.is_err());
    assert_eq!(std::fs::read_to_string(data.path().join("templates/universe/index.json")).unwrap(), before);

    // corrupted archive: clear error, no project folder left behind
    let parent = tempfile::tempdir().unwrap();
    let e = instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "P").await.unwrap_err().to_string();
    assert!(e.contains("illisible"), "{e}");
    assert!(!parent.path().join("P").exists());
    assert!(!data.path().join("templates/universe/pkgs/lettre-1.2.0.tar.gz").exists());
    // offline (closed port)
    let e = refresh(data.path(), "http://127.0.0.1:9/preview").await.unwrap_err().to_string();
    assert!(e.contains("Réseau indisponible"), "{e}");
}

/// Connection cut twice while the template is downloaded: the third attempt creates the project. Always cut: an error, and no empty folder.
#[tokio::test]
async fn une_connexion_qui_rate_est_retentee() {
    for (cuts, works) in [(2, true), (usize::MAX, false)] {
        let data = tempfile::tempdir().unwrap();
        let (index, _) = serve(HashMap::from([("/preview/index.json", (200, INDEX.as_bytes().to_vec()))]));
        refresh(data.path(), &index).await.unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/preview", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(0usize));
        let count = seen.clone();
        std::thread::spawn(move || {
            let pkg = tar_gz(&[("template/letter.typ", b"= A")]);
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { return };
                let _ = s.read(&mut [0u8; 4096]);
                let n = { let mut c = count.lock().unwrap(); *c += 1; *c };
                if n <= cuts { continue; }
                let _ = s.write_all(format!("HTTP/1.1 200 X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", pkg.len()).as_bytes());
                let _ = s.write_all(&pkg);
            }
        });
        let parent = tempfile::tempdir().unwrap();
        let r = instantiate(data.path(), &base, "lettre", "1.2.0", parent.path(), "fl").await;
        assert_eq!(r.is_ok(), works, "{r:?}");
        assert_eq!(parent.path().join("fl").join("letter.typ").is_file(), works);
        assert_eq!(parent.path().join("fl").exists(), works, "aucun dossier vide ne reste");
        assert_eq!(*seen.lock().unwrap(), 3);
    }
}
