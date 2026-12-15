/** Copie un texte dans le presse-papiers. Renvoie `false` (sans erreur) si l'ordinateur le refuse. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
