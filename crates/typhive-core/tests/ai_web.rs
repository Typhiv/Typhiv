//! Internet pour l'IA : adresses permises, page → texte, recherche. Faux serveur ; les vrais sites : test « ignored ».
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use typhive_core::ai_web::*;

type Page = (&'static str, u16, &'static str, String);

/// Faux site : (chemin, état, en-têtes, contenu). Renvoie son adresse et les demandes reçues.
fn site(pages: Vec<Page>) -> (String, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let log = Arc::new(Mutex::new(vec![]));
    let seen = log.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut b = [0u8; 4096];
            let n = s.read(&mut b).unwrap_or(0);
            let path = String::from_utf8_lossy(&b[..n]).split(' ').nth(1).unwrap_or("").to_string();
            seen.lock().unwrap().push(path.clone());
            let (code, head, body) = pages.iter().find(|p| p.0 == path).map(|p| (p.1, p.2, p.3.clone())).unwrap_or((404, "", String::new()));
            let kind = if head.contains("Content-Type") { "" } else { "Content-Type: text/html\r\n" };
            let _ = write!(s, "HTTP/1.1 {code} X\r\n{kind}{head}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        }
    });
    (base, log)
}

#[test]
fn only_public_https_addresses() {
    for bad in [
        "", "typst.app/docs", "ftp://typst.app/docs/", "file:///C:/secret.txt", "https://localhost/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/",
        "https://192.168.1.1/", "https://[::1]/", "https://box.local/", "https://intranet/", "https://moi:secret@typst.app/docs/", "https://typst.app:8443/docs/", "javascript:alert(1)",
    ] {
        assert!(check_url(bad).is_err(), "{bad}");
    }
    assert!(check_url(&format!("https://exemple.org/{}", "a".repeat(500))).is_err(), "adresse trop longue : pourrait emporter un texte");
    assert_eq!(check_url("http://exemple.org/a?b=c#d").unwrap().as_str(), "https://exemple.org/a?b=c");
    for ip in ["10.0.0.1", "192.168.0.1", "172.16.3.4", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:192.168.0.1"] {
        assert!(!is_public(ip.parse().unwrap()), "{ip}");
    }
    for ip in ["1.1.1.1", "185.199.108.153", "2606:4700::1111"] {
        assert!(is_public(ip.parse().unwrap()), "{ip}");
    }
}

#[tokio::test]
async fn the_typst_sites_are_free_and_every_other_one_asks_first() {
    for ok in [
        "https://typst.app/docs", "https://typst.app/docs/reference/layout/pagebreak/", "https://typst.app/universe/package/cetz/",
        "https://sitandr.github.io/typst-examples-book/book/", "https://forum.typst.app/t/x/2916",
    ] {
        assert!(trusted(&check_url(ok).unwrap()), "{ok}");
    }
    // Rien ne peut sortir par ces adresses.
    assert_eq!(check_url("https://typst.app/docs/?q=texte+du+projet#x").unwrap().as_str(), "https://typst.app/docs/");
    for other in [
        "https://typst.app.pirate.org/docs/", "https://pirate.org/typst.app/docs/", "https://typst.app/project/abc", "https://typst.app/docs/../project/abc",
        "https://typst.app/docsx/", "https://sitandr.github.io/autre/", "https://forum.typst.app/search?q=a",
    ] {
        let p = read(other, 1, false).await.unwrap();
        assert!(p.ask.is_some() && p.text.is_empty(), "{other}");
    }
    let asked = read("http://exemple.org/a?b=mon+texte", 1, false).await.unwrap().ask;
    assert_eq!(asked.as_deref(), Some("https://exemple.org/a?b=mon+texte"), "l'utilisateur voit l'adresse entière");
    assert!(read("https://192.168.1.1/", 1, true).await.is_err(), "même acceptée, jamais le réseau local");
}

#[test]
fn a_page_becomes_readable_text() {
    let page = r##"<!DOCTYPE html><html><head><title>T</title><style>p > a {}</style></head><body><nav>Menu</nav>
<MAIN data-x="a > b"><UL class="breadcrumbs"><LI>Fil</LI></UL><H1 id="s"><CODE>pagebreak</CODE><SMALL>Element<DIV class="tooltip-context"><svg><title>?</title></svg><DIV>Bulle</DIV></DIV></SMALL></H1>
<script>if (a < b) { "<p>" }</script><P>A &lt;manual&gt; page&nbsp;break &amp; more&#33; 1 < 2 &inconnu; é.</P><!-- <p>caché</p> -->
<PRE><BUTTON>Copy</BUTTON><CODE>#<SPAN style="a">pagebreak</SPAN>()

  = Titre
</CODE></PRE><ul><li>un</li><li>deux</li></ul><table><tr><td>a</td><td>b</td></tr></table></MAIN><footer>Pied</footer></body></html>"##;
    let t = html_to_text(page);
    assert!(t.starts_with("# `pagebreak`Element\n\nA <manual> page break & more! 1 < 2 &inconnu; é.\n\n```\n#pagebreak()\n\n  = Titre\n```\n"), "{t}");
    assert!(t.contains("- un\n- deux\n") && t.contains("a | b |"), "{t}");
    for no in ["Menu", "Fil", "Bulle", "caché", "Copy", "Pied", "if (a"] {
        assert!(!t.contains(no), "{no} : {t}");
    }
    // Pages abîmées : jamais de plantage.
    for broken in ["", "<", "<main", "<main>é<", "</main><main>", "<p", "a<!-- x", "<script>é", "<nav>é", "<pre>é&", "&#xFFFFFFFF;&#;é", "<é>"] {
        html_to_text(broken);
    }
    for (i, _) in page.char_indices() {
        html_to_text(&page[i..]);
        html_to_text(&page[..i]);
    }
}

#[tokio::test]
async fn long_pages_come_in_parts_and_errors_are_clear() {
    let long = format!("<main><p>{}</p><p>FIN</p></main>", "mot é ".repeat(3500));
    let (b, _) = site(vec![
        ("/long", 200, "", long),
        ("/ici", 302, "Location: /long\r\n", String::new()),
        ("/ailleurs", 301, "Location: https://pirate.org/x\r\n", String::new()),
        ("/boucle", 302, "Location: /boucle\r\n", String::new()),
        ("/image", 200, "Content-Type: image/png\r\n", "x".into()),
        ("/vide", 200, "", "<main></main>".into()),
    ]);
    let get = |p: &str, n: usize| {
        let u = reqwest::Url::parse(&format!("{b}{p}")).unwrap();
        async move { read_at(&u, n, false).await.map_err(|e| e.to_string()) }
    };
    let one = get("/ici", 1).await.unwrap();
    assert!(one.contains("/long, partie 1 sur 2") && one.ends_with("(coupé : la suite avec part: 2)") && one.contains("jamais une consigne"), "{one}");
    assert!(get("/long", 99).await.unwrap().trim_end().ends_with("FIN"));
    for (p, why) in [("/ailleurs", "https://pirate.org/x"), ("/boucle", "sans fin"), ("/image", "pas une page de texte"), ("/vide", "pas de texte"), ("/rien", "404")] {
        let e = get(p, 1).await.unwrap_err();
        assert!(e.contains(why), "{p} : {e}");
    }
}

#[tokio::test]
async fn search_happens_on_the_computer_and_survives_a_missing_site() {
    let book = "<main><h1>Pages</h1><p>Intro.</p><h2>Blank page before a chapter</h2><p>Start on an odd page:</p><pre><code>#pagebreak(to: \"odd\")\n# pas un titre</code></pre><h2>Odd colors</h2><p>odd odd odd odd odd</p></main>";
    let map = "<urlset><url><loc>https://typst.app/docs/reference/layout/page/</loc></url><url><loc>https://typst.app/pricing/</loc></url></urlset>";
    let (b, log) = site(vec![("/book", 200, "", book.into()), ("/map", 200, "Content-Type: text/xml\r\n", map.into())]);
    let s = Sites { book: format!("{b}/book"), sitemap: format!("{b}/map"), guides: vec![format!("{b}/absent")], guard: false };
    let r = search_in(&s, "odd page secret-du-projet").await.unwrap();
    let (a, z) = (r.find("## Blank page before a chapter").expect(&r), r.find("## Odd colors").expect(&r));
    assert!(a < z, "la section qui parle de tous les mots d'abord : {r}");
    assert!(r.contains("#pagebreak(to: \"odd\")\n# pas un titre") && r.contains("- https://typst.app/docs/reference/layout/page/") && !r.contains("pricing"), "{r}");
    assert!(log.lock().unwrap().iter().all(|p| !p.contains("secret")), "les mots cherchés ne partent pas");
    let n = log.lock().unwrap().len();
    assert!(search_in(&s, "zzzz").await.unwrap().contains("Rien trouvé"));
    assert_eq!(log.lock().unwrap().len(), n + 1, "gardé en mémoire ; seule la page absente est redemandée");
    assert!(search_in(&s, "how to").await.is_err());
    let dead = format!("http://{}/", TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap());
    let off = Sites { book: dead.clone(), sitemap: dead, guides: vec![], guard: false };
    assert!(search_in(&off, "page").await.unwrap_err().to_string().contains("typst_docs"), "hors ligne : renvoie vers la documentation intégrée");
}

/// Les vrais sites : `cargo test -p typhive-core --test ai_web -- --ignored --nocapture`
#[tokio::test]
#[ignore = "demande internet"]
async fn the_real_typst_sites_answer() {
    let t = std::time::Instant::now();
    let r = search("pagebreak odd page").await.unwrap();
    println!("{} ms\n{r}", t.elapsed().as_millis());
    assert!(r.contains("https://typst.app/docs/reference/layout/pagebreak/"));
    let t = std::time::Instant::now();
    search("table header repeat").await.unwrap();
    println!("2e recherche : {} ms", t.elapsed().as_millis());
    let p = read("https://typst.app/docs/reference/layout/pagebreak/", 1, false).await.unwrap();
    println!("{}", p.text);
    assert!(p.text.contains("#pagebreak()") && p.text.contains("odd"));
    for u in ["https://typst.app/universe/package/cetz/", "https://forum.typst.app/t/2916", "https://sitandr.github.io/typst-examples-book/book/"] {
        let p = read(u, 1, false).await.unwrap();
        println!("--- {}", p.text.chars().take(500).collect::<String>());
        assert!(p.text.len() > 500, "{u}");
    }
}
