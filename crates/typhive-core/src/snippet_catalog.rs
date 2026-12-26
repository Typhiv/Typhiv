//! Snippet catalogue hosted on GitHub: a `snippets.json` file at the root of a repository.
//! Copy kept in cache to work offline.
use crate::error::{Error, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogItem {
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub prefix: String,
    pub body: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub repo: String,
}

fn cache_path(data: &Path, repo: &str) -> PathBuf {
    data.join("snippet-catalog").join(format!("{}.json", repo.replace('/', "__")))
}

pub fn parse(text: &str, repo: &str) -> Result<Vec<CatalogItem>> {
    let mut v: Vec<CatalogItem> = serde_json::from_str(text).map_err(|e| Error::msg(format!("snippets.json invalide : {e}")))?;
    v.retain(|i| !i.name.trim().is_empty() && !i.body.is_empty());
    v.truncate(2000);
    for i in &mut v {
        i.repo = repo.to_string();
    }
    Ok(v)
}

/// Reads the local cache of a repository (empty if it does not exist).
pub fn cached(data: &Path, repo: &str) -> Vec<CatalogItem> {
    std::fs::read_to_string(cache_path(data, repo)).ok().and_then(|t| parse(&t, repo).ok()).unwrap_or_default()
}

/// Downloads a repository's catalogue and updates the cache.
pub async fn refresh(data: &Path, repo: &str) -> Result<Vec<CatalogItem>> {
    if !crate::templates::valid_repo(repo) {
        return Err(Error::msg("Dépôt invalide : écrivez-le sous la forme « propriétaire/dépôt »."));
    }
    let client = reqwest::Client::builder()
        .user_agent(concat!("typhive/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| Error::msg(e.to_string()))?;
    let resp = client
        .get(format!("https://raw.githubusercontent.com/{repo}/HEAD/snippets.json"))
        .send()
        .await
        .map_err(|e| Error::msg(format!("Réseau indisponible : {e}")))?;
    if !resp.status().is_success() {
        return Err(Error::msg(format!("« snippets.json » introuvable dans {repo} ({}).", resp.status().as_u16())));
    }
    let text = resp.text().await.map_err(|e| Error::msg(e.to_string()))?;
    if text.len() > 2_000_000 {
        return Err(Error::msg("Catalogue trop volumineux."));
    }
    let items = parse(&text, repo)?;
    let p = cache_path(data, repo);
    std::fs::create_dir_all(p.parent().unwrap())?;
    std::fs::write(&p, &text)?;
    Ok(items)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_and_filters() {
        let v = parse(r#"[{"name":"A","body":"x","category":"c"},{"name":"","body":"y"},{"name":"B","body":""}]"#, "o/r").unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].repo, "o/r");
        assert!(parse("pas du json", "o/r").is_err());
    }
}
