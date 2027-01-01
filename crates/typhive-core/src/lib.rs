//! Typhiv core: everything that is not the interface.
//! This crate does not depend on Tauri, so it can be tested on its own (`cargo test -p typhive-core`).

pub mod access;
pub mod accounts;
pub mod ai;
pub mod backup;
pub mod signature;
pub mod bib;
pub mod cite_style;
mod click_back;
pub mod commons;
pub mod convert;
pub mod data;
pub mod deck;
pub mod deck_look;
pub mod merge;
pub mod refmap;
pub mod note_spot;
pub mod snippet_catalog;
pub mod engine;
pub mod error;
pub mod fsx;
pub mod git;
pub mod glossary;
pub mod sources;
pub mod grammar;
pub mod guard;
pub mod github;
pub mod journal;
pub mod org_admin;
pub mod preview_cache;
pub mod status;
pub mod project;
pub mod recycle;
pub mod session;
pub mod slides;
pub mod spell;
pub mod team;
pub mod team_templates;
pub mod team_trash;
pub mod template_hes;
pub mod templates;
pub mod theme;
pub mod store;
pub mod suggestions;
pub mod tools;
pub mod ai_web;
pub mod typst_docs;
pub mod typst_guide;
pub mod universe;
pub mod update;
pub mod video;
pub mod visual_diff;
pub mod web_export;
pub mod world;

pub use error::{Error, Result};

/// Version of the bundled Typst engine (must follow the `typst` dependency in Cargo.toml).
pub const TYPST_VERSION: &str = "0.15.1";
