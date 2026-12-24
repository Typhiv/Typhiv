//! Typhiv core : tout ce qui n'est pas de l'interface.
//! Ce crate ne dépend pas de Tauri, il est donc testable seul (`cargo test -p typhive-core`).

pub mod accounts;
pub mod ai;
pub mod backup;
pub mod signature;
pub mod bib;
mod click_back;
pub mod commons;
pub mod note_spot;
pub mod snippet_catalog;
pub mod engine;
pub mod error;
pub mod fsx;
pub mod git;
pub mod grammar;
pub mod guard;
pub mod github;
pub mod journal;
pub mod org_admin;
pub mod preview_cache;
pub mod progress;
pub mod project;
pub mod recycle;
pub mod session;
pub mod slides;
pub mod spell;
pub mod team;
pub mod team_templates;
pub mod team_trash;
pub mod templates;
pub mod store;
pub mod suggestions;
pub mod tools;
pub mod ai_web;
pub mod typst_docs;
pub mod typst_guide;
pub mod universe;
pub mod update;
pub mod video;
pub mod web_export;
pub mod world;

pub use error::{Error, Result};

/// Version du moteur Typst embarqué (doit suivre la dépendance `typst` du Cargo.toml).
pub const TYPST_VERSION: &str = "0.15.1";
