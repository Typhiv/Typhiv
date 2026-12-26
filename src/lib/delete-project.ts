// "Delete the folder…" of a project from the home page (requested by the user, 20 Dec 2026): the cross only
// removes the project from the home page; here the whole folder goes to the system trash, after copying its name.

/** The copied name matches (spaces at the start and end ignored; capitals and accents count). `expected` absent: nothing to copy. */
export function typedMatches(expected: string | undefined, typed: string): boolean {
  if (expected === undefined) return true;
  const want = expected.normalize("NFC").trim();
  return want.length > 0 && typed.normalize("NFC").trim() === want;
}

/** Folder name, as it is copied ("C:\Cours\Thèse\" → "Thèse"). */
export function folderName(root: string): string {
  return root.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? root;
}
