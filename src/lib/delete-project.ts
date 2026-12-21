// « Supprimer le dossier… » d'un projet depuis l'accueil (demandé par l'utilisateur, 20.12.2026) : la croix ne fait que
// retirer le projet de l'accueil ; ici le dossier entier part à la corbeille de l'ordinateur, après avoir recopié son nom.

/** Le nom recopié correspond (espaces au début et à la fin ignorés ; majuscules et accents comptent). `expected` absent : rien à recopier. */
export function typedMatches(expected: string | undefined, typed: string): boolean {
  if (expected === undefined) return true;
  const want = expected.normalize("NFC").trim();
  return want.length > 0 && typed.normalize("NFC").trim() === want;
}

/** Nom du dossier, tel qu'on le recopie (« C:\Cours\Thèse\ » → « Thèse »). */
export function folderName(root: string): string {
  return root.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? root;
}
