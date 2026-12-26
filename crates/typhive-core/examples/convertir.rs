//! Try a conversion: `cargo run -p typhive-core --example convertir -- file folder [propre]`.
use typhive_core::convert;
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let file = std::path::Path::new(&a[0]);
    let name = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    match convert::import(file, std::path::Path::new(&a[1]), &name, a.get(2).is_some(), "fr") {
        Ok(r) => {
            println!("{r:?}");
            use base64::Engine as _;
            let req = typhive_core::engine::CompileRequest { root: r.root.clone(), main: r.main.clone(), overlay: Default::default() };
            let root = std::path::Path::new(&r.root);
            let _ = typhive_core::engine::Engine::new().export_pdf(&req, &root.join("sortie.pdf"));
            for p in 0..r.pages.min(6) {
                if let Ok((b, _)) = typhive_core::engine::Engine::new().page_image(&req, p + 1) {
                    let _ = std::fs::write(root.join(format!("page-{}.png", p + 1)), base64::engine::general_purpose::STANDARD.decode(b.rsplit(',').next().unwrap_or("")).unwrap_or_default());
                }
            }
        }
        Err(e) => println!("ERREUR {e}"),
    }
}
