// "Read-only" projects: GitHub lets the person read them, not push versions. One can look at everything,
// compile and export, but modify nothing.
//
// The lock is set in a single place, the gateway to the engine (src/api.ts): even if a button, a shortcut
// or an automatic task were forgotten in the interface, the command is refused here. The buttons are removed as well,
// so that the screen stays clear. (A test checks that each command tied to a project is in one of the two lists.)

export const READ_ONLY = "Ce projet est en lecture seule : vous pouvez le lire, le compiler et l'exporter, mais pas le modifier.";

/** Same folder, written "C:\\Projets\\X" or "c:/projets/x/". */
export const sameRoot = (a: string, b: string) => rootKey(a) === rootKey(b);
export const rootKey = (root: string) => {
  const s = root.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s;
};

const locked = new Set<string>();
export const isReadOnly = (root: string | null | undefined) => !!root && locked.has(rootKey(root));
export function setLocked(root: string, on: boolean) {
  if (on) locked.add(rootKey(root));
  else locked.delete(rootKey(root));
}

/** Commands that change the project, its versions or its GitHub repository: refused in read-only mode. */
export const WRITE_COMMANDS: ReadonlySet<string> = new Set([
  "write_text", "video_helper", "video_copy", "slides_helper", "slides_renew", "schemas_helper", "charts_helper", "annotations_write", "annotations_tidy", "create_file", "create_dir", "delete_entry", "trash_restore", "trash_purge", "rename_entry", "replace_file", "import_paths", "set_main_file", "replace_project",
  "save_pasted_image", "rename_label", "rename_symbol", "project_template_set", "clean_comments", "suggestion_save", "suggestion_delete", "status_set", "commons_use", "commons_update", "commons_unlink", "bib_add", "references_install", "backup_restore", "reduce_images",
  "claims_set", "git_init", "git_stage", "git_stage_all", "git_repair_push", "git_unstage", "git_commit", "git_create_tag", "git_delete_tag", "git_share_tag",
  "git_restore_version", "git_push", "git_resolve_conflicts", "git_resolve_side", "git_finish_merge",
  "github_publish", "github_set_visibility", "github_invite", "github_remove_collaborator", "github_cancel_invitation",
]);

/**
 * Commands tied to a project that stay allowed: read, compile, export, copy elsewhere, pull the latest
 * version. "git_discard", "git_abort_merge" and "git_clean_untracked" only go back to the team's version;
 * "project_relocate" only stores the folder elsewhere (the engine reserves renaming for the project administrator);
 * the "video_…" commands keep the consents on this computer, outside the project;
 * "git_remove_remote" and "git_remove_repo" detach the folder from GitHub (it then becomes one's own project).
 */
export const READ_COMMANDS: ReadonlySet<string> = new Set([
  "compile_retry",
  "open_project", "video_status", "video_decide", "video_link", "video_describe", "video_keep_offline", "video_open", "annotations_read", "annotation_preview", "schema_preview", "chart_preview", "deck_read", "deck_arrange", "ref_map", "cite_state", "cite_change", "cite_preview", "glossary_read", "sources_read", "sources_edit", "sources_rename", "sources_connect", "glossary_edit", "glossary_connect", "list_tree", "read_text", "read_blob", "open_in_system", "get_main_file", "main_choices", "search_project", "render_page", "preview_save", "preview_cached", "scan_comments", "suggestions_list", "status_get", "commons_status",
  "hover_info", "signature_help", "definition_at", "project_duplicate", "project_template_get", "outline_document", "export_clean_zip", "bib_analyze",
  "template_save", "prefetch_packages", "backup_now", "backup_list", "compared_page", "backup_versions", "claims_load", "git_incoming", "zip_export", "list_fonts", "check_files",
  "preview_click", "preview_locate", "preview_search", "git_status", "git_log", "git_diff", "git_changed_between", "git_file_at",
  "git_set_identity", "git_fetch", "git_pull", "git_conflict_segments", "git_abort_merge", "git_discard", "project_functions", "git_maintenance", "git_repo_size",
  "git_clean_preview", "git_clean_untracked", "git_remove_remote", "git_remove_repo", "github_repo_info", "github_collaborators",
  "github_best_account", "project_relocate", "project_rename_right",
]);

/** Must the command be refused? (`args.rootPath` = the folder concerned) */
export const refuses = (cmd: string, args?: Record<string, unknown>) =>
  WRITE_COMMANDS.has(cmd) && typeof args?.["rootPath"] === "string" && isReadOnly(args["rootPath"]);

export interface RepoAccess { private: boolean; can_write?: boolean }

/**
 * Must we lock? Yes if GitHub refuses writing to a private project or one of one's teams' projects. No for someone
 * else's public project (a downloaded example, adapted at home), nor when GitHub says nothing.
 */
export const mustLock = (repo: RepoAccess | null, inTeam: boolean) => !!repo && repo.can_write === false && (repo.private || inTeam);

/** Left panels that make sense without being able to modify. */
export const READ_PANELS = ["files", "search", "git", "outline"] as const;
export const panelAllowed = (panel: string, readOnly: boolean) => !readOnly || (READ_PANELS as readonly string[]).includes(panel);
