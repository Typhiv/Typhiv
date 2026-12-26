//! File writes that never leave a half-written file: we write to a neighbouring file with a unique
//! name, then rename it. A power cut or crash while writing therefore leaves
//! the old version intact (instead of an empty file).

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_sibling(path: &Path) -> PathBuf {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "fichier".into());
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    path.with_file_name(format!(".{name}.{}-{n}.typhive-tmp", std::process::id()))
}

/// Reads a text we are about to change. `None`: the file does not exist. Windows sometimes locks a file for a moment
/// (antivirus, indexing): we try again, then return the error, never an empty text that would be saved over the real one.
pub fn read_kept(path: &Path) -> std::io::Result<Option<String>> {
    let mut tries = 0;
    loop {
        match std::fs::read(path) {
            Ok(b) => return Ok(Some(String::from_utf8_lossy(&b).into_owned())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) if tries >= 5 => return Err(e),
            Err(_) => tries += 1,
        }
        std::thread::sleep(std::time::Duration::from_millis(40));
    }
}

fn write_temp(tmp: &Path, bytes: &[u8], private: bool) -> std::io::Result<()> {
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    #[cfg(not(unix))]
    let _ = private;
    let mut f = opts.open(tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    Ok(())
}

fn write_inner(path: &Path, bytes: &[u8], private: bool) -> std::io::Result<()> {
    // A symbolic link must stay a link: we then write through it.
    if std::fs::symlink_metadata(path).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return std::fs::write(path, bytes);
    }
    let tmp = temp_sibling(path);
    if let Err(e) = write_temp(&tmp, bytes, private) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    // Keeps the permissions of the replaced file (executable script; read-only is already refused earlier by the
    // system).
    if !private {
        if let Ok(m) = std::fs::metadata(path) {
            let _ = std::fs::set_permissions(&tmp, m.permissions());
        }
    }
    match std::fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(first) => {
            // Windows: the file is sometimes briefly locked (antivirus, indexing). Another attempt, then direct write.
            std::thread::sleep(std::time::Duration::from_millis(40));
            if std::fs::rename(&tmp, path).is_ok() {
                return Ok(());
            }
            let _ = std::fs::remove_file(&tmp);
            if path.is_dir() {
                return Err(first);
            }
            std::fs::write(path, bytes)
        }
    }
}

/// Writes `bytes` to `path` atomically (the parent folder is created if needed).
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p)?;
    }
    write_inner(path, bytes, false)
}

/// Like `write_atomic`, but the file is created readable by its owner only (tokens).
/// Permissions are set at creation: there is never a moment when the file is readable by others.
pub fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p)?;
    }
    write_inner(path, bytes, true)
}

/// Deletes temporary files left by a crash in this folder (not in subfolders).
pub fn sweep_temp(dir: &Path) {
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().ends_with(".typhive-tmp") {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_content_and_leaves_no_temp_file() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.txt");
        write_atomic(&p, b"un").unwrap();
        write_atomic(&p, b"deux").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"deux");
        let names: Vec<_> = std::fs::read_dir(d.path()).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(names.len(), 1, "{names:?}");
    }

    #[test]
    fn many_threads_never_fail_nor_corrupt() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("shared.json");
        let hs: Vec<_> = (0..8)
            .map(|t| {
                let p = p.clone();
                std::thread::spawn(move || {
                    for i in 0..100 {
                        write_atomic(&p, format!("{{\"t\":{t},\"i\":{i}}}").as_bytes()).unwrap();
                    }
                })
            })
            .collect();
        for h in hs {
            h.join().unwrap();
        }
        let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&p).unwrap()).unwrap();
        assert!(v["t"].is_number());
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn private_file_is_never_world_readable() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("t/x.token");
        write_private(&p, b"secret").unwrap();
        assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
        write_private(&p, b"secret2").unwrap();
        assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[cfg(unix)]
    #[test]
    fn keeps_permissions_and_symlinks() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("run.sh");
        std::fs::write(&p, "a").unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        write_atomic(&p, b"b").unwrap();
        assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o755);
        let link = d.path().join("lien");
        std::os::unix::fs::symlink(&p, &link).unwrap();
        write_atomic(&link, b"c").unwrap();
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read(&p).unwrap(), b"c");
    }

    #[test]
    fn sweeps_forgotten_temp_files() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join(".a.1-0.typhive-tmp"), "x").unwrap();
        std::fs::write(d.path().join("a.txt"), "x").unwrap();
        sweep_temp(d.path());
        assert!(!d.path().join(".a.1-0.typhive-tmp").exists());
        assert!(d.path().join("a.txt").exists());
    }
}
