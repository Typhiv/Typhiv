//! Accessible PDF (PDF/UA): what is missing is found, answers written at the given place are enough, the preview does not
//! change.
use std::collections::HashMap;
use std::path::Path;
use typhive_core::access::{describe_formulas, AccessReport};
use typhive_core::engine::{CompileRequest, Engine};

fn req(d: &Path) -> CompileRequest {
    CompileRequest { root: d.to_string_lossy().into(), main: "main.typ".into(), overlay: HashMap::new() }
}

/// Writes an answer exactly like the interface: at the given UTF-16 position.
fn answer(d: &Path, r: &AccessReport, i: usize, text: &str) {
    let f = r.issues[i].fix.as_ref().unwrap_or_else(|| panic!("pas de réparation : {:?}", r.issues[i]));
    let p = d.join(&f.file);
    let mut u: Vec<u16> = std::fs::read_to_string(&p).unwrap().encode_utf16().collect();
    let add: Vec<u16> = format!("{}{text}{}", f.before, f.after).encode_utf16().collect();
    u.splice(f.at..f.at, add);
    std::fs::write(p, String::from_utf16(&u).unwrap()).unwrap();
}

fn picture(p: &Path) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    image::RgbImage::from_pixel(8, 8, image::Rgb([200, 30, 30])).save(p).unwrap();
}

#[test]
fn tout_ce_qui_manque_est_demande_puis_le_pdf_est_accepte() {
    let d = tempfile::tempdir().unwrap();
    picture(&d.path().join("img/a.png"));
    std::fs::create_dir_all(d.path().join("ch")).unwrap();
    std::fs::write(d.path().join("main.typ"), "= Été 🎉 *fort*\n\nL'énergie $E = m c^2$ et $ sum_(k=1)^n k $ <eq>\n\n#image(\"img/a.png\")\n#image(\"img/a.png\", width: 2cm,)\n#figure(image(\"img/a.png\"), caption: [A])\n#figure[#rect()]\n#include \"ch/un.typ\"\n").unwrap();
    std::fs::write(d.path().join("ch/un.typ"), "== Suite\n#let m = $x$\n#m et #$y$ #figure(\n  image(\"../img/a.png\"),\n  caption: [B $z$],\n)\n").unwrap();
    let e = Engine::new();
    let r = e.access_check(&req(d.path())).unwrap();
    assert!(!r.ok);
    assert_eq!(r.title, "Été 🎉 fort");
    let kinds: Vec<_> = r.issues.iter().map(|i| i.kind).collect();
    assert_eq!(kinds.iter().filter(|k| **k == "title").count(), 1, "{kinds:?}");
    assert!(kinds.iter().filter(|k| **k == "alt").count() >= 4, "{:#?}", r.issues);
    assert!(r.issues.iter().filter(|i| i.kind == "alt" && i.image.is_some()).all(|i| i.image.as_deref() == Some("img/a.png")), "{:#?}", r.issues);
    // The export refuses while something is missing, without leaving a file behind.
    let dest = d.path().join("x.pdf");
    assert!(e.export(&req(d.path()), &dest, "pdfua", 0).is_err() && !dest.exists());
    // Answer everything, one question at a time as in the window (positions are read again each time).
    let mut left = 20;
    loop {
        let r = e.access_check(&req(d.path())).unwrap();
        if r.ok { break }
        assert!(left > 0, "ne finit pas : {:#?}", r.issues);
        left -= 1;
        let i = r.issues.iter().position(|i| i.fix.is_some()).unwrap_or_else(|| panic!("rien à écrire : {:#?}", r.issues));
        answer(d.path(), &r, i, "Un carré rouge");
    }
    e.export(&req(d.path()), &dest, "pdfua", 0).unwrap();
    let pdf = std::fs::read(&dest).unwrap();
    assert!(pdf.windows(6).any(|w| w == b"pdfuai"), "la norme est écrite dans le PDF");
}

#[test]
fn titres_mal_emboites_et_document_casse() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("main.typ"), "#set document(title: \"T\")\n= Un\n=== Trois\n").unwrap();
    let r = Engine::new().access_check(&req(d.path())).unwrap();
    assert_eq!((r.issues.len(), r.issues[0].kind, r.issues[0].line), (1, "heading", 3));
    std::fs::write(d.path().join("main.typ"), "#set document(title: \"T\")\n= Un\n#oups\n").unwrap();
    assert!(Engine::new().access_check(&req(d.path())).unwrap_err().to_string().contains("main.typ:3"));
}

#[test]
fn decrire_les_formules_ne_change_pas_les_pages() {
    let src = "#set page(width: 12cm, height: 9cm)\n#set math.equation(numbering: \"(1)\")\n= T\nAvant $a/b \"été\" \\ c$ après $x$, voir @e.\n$ sum_(i=0)^n i & = 1 \\ & = 2 $ <e>\n- un $y$\n#table(columns: 2, $p$, [$q$])\n#let f(x) = $#x + 1$\n#f($z$)\n#align(center)[$w$]\n// $commentaire$\n`$code$`\n#if true { $v$ }\n";
    let (now, n) = describe_formulas(src);
    assert!(n >= 9, "{n}");
    assert!(now.contains("// $commentaire$") && now.contains("`$code$`"));
    let shot = |text: &str| {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("main.typ"), text).unwrap();
        let files = Engine::new().export(&req(d.path()), &d.path().join("p.png"), "png", 100).unwrap();
        files.iter().map(|f| std::fs::read(f).unwrap()).collect::<Vec<_>>()
    };
    assert!(shot(src) == shot(&now), "les pages ont changé :\n{now}");
}
