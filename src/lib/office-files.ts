// Word, Excel and PowerPoint documents kept in a project: Typhiv does not show them as text, it offers to open them in their own program.
const APPS: [string, RegExp][] = [
  ["Word", /\.(?:docx?|docm|dotx|odt|rtf)$/i],
  ["Excel", /\.(?:xlsx?|xlsm|xlsb|ods)$/i],
  ["PowerPoint", /\.(?:pptx?|pptm|ppsx|odp)$/i],
];
/** Usual program of this document; `null`: not an Office document. */
export const officeApp = (path: string): string | null => APPS.find(([, x]) => x.test(path))?.[0] ?? null;
