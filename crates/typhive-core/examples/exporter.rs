//! Try an export: `cargo run -p typhive-core --example exporter -- folder main.typ output.docx [exact | template.docx]`.
use typhive_core::{convert, engine::CompileRequest, video};
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let req = CompileRequest { root: a[0].clone(), main: a[1].clone(), overlay: Default::default() };
    let to = std::path::Path::new(&a[2]);
    let r = if a[2].ends_with("docx") {
        convert::export_docx(&req, to, "fr", a.get(3).map(std::path::Path::new))
    } else if a[2].ends_with("xlsx") {
        convert::export_xlsx(&req, to, "fr")
    } else {
        let places = video::Places::default();
        let allowed = video::Permissions::new(&std::env::temp_dir().join("typhiv-exporter"));
        let videos = video::Videos { root: std::path::Path::new(&a[0]), places: &places, permissions: &allowed };
        convert::export_pptx(&req, to, if a.get(3).is_some() { convert::Slides::Exact } else { convert::Slides::Editable }, true, &videos)
    };
    match r { Ok(r) => println!("{r:?}"), Err(e) => println!("ERREUR {e}") }
}
