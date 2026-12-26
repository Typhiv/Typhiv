//! Application update: clear messages and new attempts when the network falters.
//! (The download itself is done by Tauri's update module, in src-tauri/src/cmd_app.rs.)

/// Step of the update that failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    /// Looking for a new version (latest.json file on GitHub)
    Check,
    /// Download and installation
    Install,
}

/// Delays before each new attempt (in milliseconds): 3 attempts in all.
pub const RETRY_DELAYS_MS: [u64; 2] = [1500, 4000];

/// Does the error come from the network (cut, timeout, unreachable server)? Only those deserve a new attempt:
/// a refused signature or an invalid file will not improve by retrying.
pub fn is_network_error(raw: &str) -> bool {
    let r = raw.to_lowercase();
    [
        "error sending request",
        "timed out",
        "timeout",
        "connection",
        "connect",
        "dns",
        "network",
        "tcp",
        "tls",
        "certificate",
        "reset",
        "broken pipe",
        "eof",
        "unreachable",
        "decoding response body",
        "request or response body error",
        "status code 5",
    ]
    .iter()
    .any(|w| r.contains(w))
}

/// Message for the user: a clear sentence, then the technical detail after the "--" line
/// (the interface only shows the detail on request).
pub fn friendly_error(stage: Stage, raw: &str) -> String {
    let r = raw.to_lowercase();
    let msg = if r.contains("signature") {
        "La mise à jour téléchargée n'a pas pu être vérifiée : elle n'a pas été installée. Réessayez plus tard."
    } else if is_network_error(raw) {
        match stage {
            Stage::Check => "Impossible de joindre GitHub pour la mise à jour. Vérifiez votre connexion à Internet (un réseau d'école ou d'entreprise peut la bloquer), puis réessayez.",
            Stage::Install => "Le téléchargement de la mise à jour a échoué. Vérifiez votre connexion à Internet (un réseau d'école ou d'entreprise peut la bloquer), puis réessayez.",
        }
    } else {
        match stage {
            Stage::Check => "La recherche de mise à jour a échoué. Réessayez plus tard.",
            Stage::Install => "La mise à jour n'a pas pu être installée. Réessayez plus tard.",
        }
    };
    format!("{msg}\n--\n{raw}")
}
