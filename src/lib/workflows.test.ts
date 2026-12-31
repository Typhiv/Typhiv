// GitHub release files (.github/workflows): safeguards against the warnings seen on GitHub
// ("Node.js 20 is deprecated", "Unexpected input(s) 'uploadUpdaterJson'").
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), "utf8");
const FILES = ["release.yml", "essai.yml", "watch-upstream.yml"];

/** Minimum (major) version running on Node 24 for each action used. */
const NODE24: Record<string, number> = {
  "actions/checkout": 5,
  "actions/setup-node": 5,
  "actions/upload-artifact": 6,
  "peter-evans/create-pull-request": 8,
  "actions/github-script": 8,
};

describe("fichiers de publication GitHub", () => {
  it.each(FILES)("%s : aucune action encore sous Node 20", (f) => {
    const old: string[] = [];
    for (const m of read(f).matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@v(\d+)/g)) {
      const min = NODE24[m[1]!];
      if (min !== undefined && Number(m[2]) < min) old.push(`${m[1]}@v${m[2]} (au moins v${min})`);
    }
    expect(old).toEqual([]);
  });

  it.each(FILES)("%s : Node 24 pour construire l'interface", (f) => {
    for (const m of read(f).matchAll(/node-version:\s*(\d+)/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(24);
  });

  it("tauri-action : seulement des réglages qui existent (sinon ignorés sans erreur)", () => {
    const y = read("release.yml");
    const start = y.indexOf("tauri-apps/tauri-action@");
    expect(start).toBeGreaterThan(0);
    const withBlock = y.slice(y.indexOf("with:", start)).split(/^ {6}(?:- |#)/m)[0]!; // without the following steps
    const keys = [...withBlock.matchAll(/^ {10}([A-Za-z]+):/gm)].map((m) => m[1]);
    // Settings of tauri-action v0 (official action.yml, checked on 6 December 2026).
    const known = ["releaseId", "tagName", "releaseName", "releaseBody", "releaseDraft", "prerelease", "releaseCommitish", "projectPath",
      "distPath", "iconPath", "appName", "appVersion", "includeDebug", "includeRelease", "includeUpdaterJson", "updaterJsonPreferNsis",
      "updaterJsonKeepUniversal", "tauriScript", "args", "retryAttempts", "bundleIdentifier", "owner", "repo", "githubBaseUrl", "isGitea",
      "assetNamePattern", "uploadPlainBinary", "generateReleaseNotes"];
    expect(keys.length).toBeGreaterThan(4);
    expect(keys.filter((k) => !known.includes(k!))).toEqual([]);
    expect(keys).toContain("includeUpdaterJson");
  });
});

describe("paquet du Microsoft Store", () => {
  const file = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

  it("numéro accepté par le Store : jamais 0 en tête, 0 à la fin, toujours croissant", async () => {
    const { storeVersion } = (await import(/* @vite-ignore */ new URL("../../scripts/store-msix.mjs", import.meta.url).href)) as { storeVersion: (v: string) => string };
    expect(["0.4.0", "0.4.12", "1.0.0"].map(storeVersion)).toEqual(["1.4.0.0", "1.4.12.0", "2.0.0.0"]);
    expect(() => storeVersion("v0.4")).toThrow();
  });

  it("the number goes into the real field of the manifest, not into a comment (0.6.3 package refused by makeappx)", async () => {
    const { storeManifest } = (await import(/* @vite-ignore */ new URL("../../scripts/store-msix.mjs", import.meta.url).href)) as { storeManifest: (t: string, v: string) => string };
    const real = storeManifest(file("src-tauri/windows/store/AppxManifest.xml"), "0.6.3");
    expect(/<Identity [^>]* Version="([^"]*)"/.exec(real)?.[1]).toBe("1.6.3.0");
    expect(real).not.toContain("@VERSION@");
    const trap = storeManifest('<!-- "@VERSION@" is filled in later --><Identity Name="A" Version="@VERSION@" />', "0.6.3");
    expect(trap).toContain('<Identity Name="A" Version="1.6.3.0" />');
    expect(() => storeManifest('<Identity Name="A" Version="1.0.0.0" />', "0.6.3")).toThrow();
  });

  it("manifeste : identité de Partner Center, bon programme, aucune autre autorisation", () => {
    const m = file("src-tauri/windows/store/AppxManifest.xml");
    const main = (JSON.parse(file("src-tauri/tauri.conf.json")) as { mainBinaryName: string }).mainBinaryName;
    expect(m).toContain('Identity Name="AmauryWailliez.Typhiv" Publisher="CN=600DA0E2-3863-4F16-A8C8-1B5470A1C649" Version="@VERSION@"');
    expect(m).toContain(`Executable="${main}.exe"`);
    expect([...m.matchAll(/Capability Name="(\w+)"/g)].map((x) => x[1])).toEqual(["internetClient", "runFullTrust"]);
  });
});

describe("version Mac", () => {
  it("signature gratuite (« - ») : sans elle, macOS refuse l'application téléchargée sans laisser le choix", () => {
    const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as { bundle: { macOS?: { signingIdentity?: string } } };
    expect(conf.bundle.macOS?.signingIdentity).toBe("-");
  });
});
