// Help window (F1): short chapters, links to the guide and the video.
import { useEffect, useState } from "react";
import { SUPPORT_EMAIL, openExternal, openLog, reportProblem } from "../actions";
import { VIDEO_URL } from "../lib/guide";
import { ACTIONS, comboOf, pretty, readOverrides } from "../lib/keymap";
import { useStore } from "../store";
import { Btn, cx } from "./ui";

interface Topic { id: string; title: string; body: (string | { steps: string[] })[] }

export const TOPICS: Topic[] = [
  { id: "start", title: "Premiers pas", body: [
    "Typhiv est un éditeur Typst qui fonctionne sur votre ordinateur, même sans Internet. Vous écrivez à gauche, le document s'affiche à droite et se met à jour tout seul.",
    { steps: ["Cliquez sur « Nouveau projet » (ou ouvrez un dossier qui contient déjà un fichier .typ).", "Écrivez dans l'éditeur. Les erreurs sont soulignées, avec une explication en français.", "Exportez en PDF, PNG ou SVG depuis la barre du haut."] },
    "La barre de gauche ouvre les panneaux, chacun avec sa couleur et son nom : Fichiers, Recherche, Versions (Git), Snippets, Symboles, Biblio (bibliographie), Commentaires, Orthographe, Plan, Format (mise en forme) et Partage. Glissez une icône pour changer l'ordre ; les noms se cachent dans les Réglages. En bas : notifications, thème clair/sombre, Réglages et cette aide.",
  ] },
  { id: "write", title: "Écrire", body: [
    "L'éditeur colore le code, complète pendant que vous tapez et souligne les erreurs de Typst en les expliquant en français.",
    { steps: [
      "Snippets : des morceaux de code prêts à l'emploi. Tapez le début du nom puis Tab, ou choisissez-en un dans le panneau Snippets. Vous pouvez créer les vôtres et leur donner un raccourci.",
      "Symboles : le panneau Symboles insère une lettre grecque, une flèche ou une formule en un clic.",
      "Mise en forme : le panneau du même nom ajoute gras, italique, titres, listes… sans connaître la syntaxe. « Mettre le code en forme » (Ctrl+Alt+L) range l'indentation.",
      "Plan : le panneau Plan liste les titres du document. Un clic ouvre le bon fichier à la bonne ligne. Le bouton en haut du plan alterne entre « le document entier » (fichiers inclus compris) et « ce fichier seulement ».",
      "Images : collez une image du presse-papiers directement dans l'éditeur, ou déposez un fichier dans la fenêtre.",
    ] },
    "Ctrl+P ouvre rapidement un fichier, un titre ou une étiquette ; Ctrl+K ouvre la palette de commandes, où l'on trouve presque tout par son nom.",
  ] },
  { id: "files", title: "Fichiers et dossier", body: [
    "Le panneau Fichiers montre le dossier du projet. Un projet = un dossier ordinaire sur votre ordinateur : vous pouvez l'ouvrir aussi avec l'Explorateur.",
    { steps: [
      "Fichier principal (★) : celui que Typst compile. Les autres fichiers sont rattachés avec #include (chapitres) ou #import (bibliothèques).",
      "Glissez-déposez pour déplacer un fichier : Typhiv corrige les #include qui le concernent.",
      "Outils → « Vérifier les fichiers » : repère les fichiers introuvables, ceux dont le nom est cité ailleurs (« probablement utilisés ») et ceux que rien n'utilise. Chaque ligne a un aperçu, et vous pouvez supprimer une sélection.",
      "Supprimer un fichier ou un dossier l'envoie dans la corbeille de l'ordinateur : le bouton « Corbeille », qui apparaît alors à gauche dans le projet (et toujours sur l'accueil), permet de le remettre à sa place.",
      "Outils → Archive zip, Paquets hors ligne, Sauvegardes, « Alléger les grosses images », Polices (déposez des .ttf/.otf dans le dossier fonts/).",
      "Modèles : « Enregistrer comme modèle » garde le projet comme point de départ. Les modèles se gèrent depuis la page de démarrage (« Mes modèles »).",
    ] },
  ] },
  { id: "git", title: "Git et GitHub", body: [
    "Git garde l'historique de votre projet ; GitHub est un site qui en conserve une copie en ligne et permet de travailler à plusieurs. Tout cela est facultatif : sans GitHub, le reste fonctionne.",
    { steps: [
      "Version = une photo du projet à un instant donné. Dans le panneau Git : donnez un titre court puis « Enregistrer cette version ».",
      "Historique = l'album des versions. « Comparer… » montre les différences, « Revenir à cette version » restaure un état précédent sans rien effacer.",
      "Envoyer (push) dépose vos versions sur GitHub ; Récupérer (pull) ramène celles de vos collègues.",
      "Conflit = deux personnes ont modifié la même ligne. Typhiv montre les deux versions et vous choisissez.",
    ] },
    "Se connecter : « Se connecter à GitHub » affiche un code à coller sur github.com/login/device. Votre mot de passe n'est jamais vu par Typhiv ; l'accès est gardé dans le trousseau du système. Plusieurs comptes sont possibles : changez de compte dans le panneau Partage, et Typhiv retient celui à utiliser pour chaque projet.",
    "Plusieurs comptes GitHub : à l'ouverture d'un projet, Typhiv passe tout seul sur celui de vos comptes qui peut le modifier.",
    "Renommer ou déplacer un projet : menu « Dossier ▾ », ou clic droit sur un projet de la page d'accueil. « Renommer partout » change à la fois le dossier de l'ordinateur et le projet sur GitHub ; les copies de vos collègues suivent toutes seules. Un projet qui est sur GitHub ne peut être renommé que par son administrateur ; chacun peut déplacer sa copie.",
    "Corriger le texte d'un collègue sans le modifier : sélectionnez un passage, puis « ✎ Proposer une correction… » (panneau Commentaires, ou clic droit si l'assistant IA est activé). L'auteur voit l'ancien texte en rouge et le nouveau en vert, et accepte ou refuse chaque correction. Les corrections voyagent avec les versions Git.",
    "Relecture par l'IA : « ✨ Faire relire le document par l'IA… » (panneau Commentaires, assistant IA activé). Elle lit tout le document et signale les phrases incompréhensibles, les passages hors contexte, les soucis de logique et les contradictions. Ses remarques restent sur votre ordinateur ; rien ne change sans « Accepter ».",
    "Commentaires : écrivez « // @ » pour choisir une personne. Seules les personnes connues comptent : vos contacts (« Mes contacts », dans la barre de gauche de la page d'accueil), les membres de vos équipes et les auteurs du projet. Tout autre « @mot » reste un simple commentaire.",
    "Partager : panneau Partage → « Publier sur GitHub », puis invitez vos collaborateurs par leur nom GitHub. Ils reçoivent une invitation (la cloche). Cliquez sur ✋ à côté d'un fichier pour dire « je travaille dessus ».",
    "Versions automatiques : Réglages → Général, Typhiv prend lui-même une photo toutes les X minutes. Elles restent sur votre ordinateur tant que vous ne cliquez pas sur « Envoyer ».",
    "Gérer Git et GitHub (page de démarrage ou menu Dossier) : voir la taille des historiques, les alléger, nettoyer les fichiers non suivis, débrancher un projet de GitHub, ou supprimer un dépôt en ligne (le vôtre uniquement, après autorisation). Débrancher ne supprime rien : les fichiers et les versions restent sur votre ordinateur.",
    "Mode local : Réglages → Général, masque Git et le partage si vous travaillez seul. Les sauvegardes automatiques les remplacent.",
    "Le Client ID est l'identifiant public de l'application chez GitHub (ce n'est pas un mot de passe). S'il n'est pas inclus dans votre version, collez-le dans Réglages → Général.",
  ] },
  { id: "teams", title: "Équipes et lecture seule", body: [
    "Page « Équipes » (icône en organigramme à gauche de la page d'accueil, cachée pendant que vous écrivez) : une équipe est une « organisation » GitHub, avec ses sous-équipes dessous. Vous voyez le nom de toutes les sous-équipes que GitHub montre ; un cadenas signale celles où vous ne pouvez pas entrer.",
    "Plusieurs organisations : chacune a sa carte en haut de la page, avec ses propres sous-équipes, projets, rappels et discussions. Rien n'est mélangé entre elles.",
    "Modèles d'équipe : chaque équipe et chaque sous-équipe a ses modèles, sur la page « Équipes ». Tout membre peut les utiliser et en ajouter (un de ses modèles, ou un projet) ; seuls la personne qui l'a ajouté et les administrateurs peuvent changer ou supprimer un modèle. Hors ligne, les modèles déjà vus restent utilisables.",
    "À plusieurs dans un projet d'équipe (menu « Dossier ») : l'étiquette au-dessus des fichiers, ou sur la couverture, dit où en est le projet (à écrire, brouillon, à relire, fini) ; « Demander une relecture… » prévient un collègue ; « Fichiers communs de l'équipe… » ajoute le logo ou la bibliographie de l'équipe et propose leurs nouvelles versions. Un rappel de la page « Équipes » peut être confié à une seule personne. Tous vos collègues doivent avoir une version récente de Typhiv : une ancienne version efface le nom de la personne quand elle change un rappel.",
    "Administrateur d'une équipe : sur la page « Équipes », invitez ou retirez des membres, créez, renommez, déplacez ou supprimez des sous-équipes, et confiez-leur des projets. GitHub demande votre accord une seule fois, au premier changement.",
    "Projet en lecture seule : si GitHub ne vous laisse que lire un projet, Typhiv l'ouvre sans les outils de modification. Vous pouvez parcourir les fichiers, compiler, exporter le PDF, voir l'historique et récupérer la dernière version. « Faire ma copie modifiable » crée une copie à vous, séparée de l'original.",
  ] },
  { id: "spell", title: "Orthographe et grammaire", body: [
    "L'orthographe est vérifiée pendant que vous écrivez, hors ligne : les dictionnaires français, anglais et allemand sont inclus. Les mots fautifs sont soulignés ; clic droit pour corriger, ignorer ou ajouter au dictionnaire. Seul le texte est vérifié, pas le code.",
    { steps: [
      "Langue : celle du document (#set text(lang: \"fr\")). Sans indication, c'est celle choisie dans Réglages → Langue et orthographe.",
      "Mots ajoutés : « Tous mes projets » ou « Ce projet » (dans ce cas, le dictionnaire suit le projet sur GitHub).",
      "Correction automatique des fautes évidentes : désactivée par défaut, à activer dans Réglages → Langue et orthographe.",
      "Grammaire (accords, conjugaisons, ponctuation) : Réglages → Général, « Vérifier aussi la grammaire ». Elle utilise le service LanguageTool via Internet : le texte (sans le code) est envoyé. À éviter pour un document confidentiel, ou indiquez votre propre serveur LanguageTool.",
    ] },
    "Le panneau Orthographe liste les fautes du fichier ouvert ; un clic sur une faute y mène.",
  ] },
  { id: "preview", title: "Aperçu et export", body: [
    "L'aperçu se met à jour pendant que vous tapez. Cliquez dans l'aperçu pour retrouver l'endroit du code ; « ⇢ Aperçu » (Ctrl+J) fait l'inverse. Glissez la barre entre le code et l'aperçu pour changer leurs tailles (double-clic : rétablir).",
    { steps: [
      "Fichier principal / Fichier ouvert : choisit ce qui est compilé.",
      "Code / Aperçu / Les deux : choisit ce qui est affiché.",
      "Clic dans l'aperçu : va au texte que vous avez écrit ; Alt + clic : dans la fonction qui le met en page (une case des Réglages inverse les deux). Alt + F12 dans le code : montre une fonction sous la ligne, sans la quitter.",
      "Historique d'un fichier : panneau Versions, « 🕘 Fichier ouvert ». Choisissez un jour, puis « ↩ Reprendre ce passage » pour en remettre un seul morceau. Marche aussi sans Git, avec les sauvegardes automatiques.",
      "Présenter (F5) : le document en plein écran, page par page. Ctrl+molette ou pincement du pad pour zoomer, double-clic pour zoomer ou revenir à la page entière, flèches pour tourner les pages.",
      "Vidéos : tapez « / » puis « Vidéo » pour ajouter un fichier MP4 ou WebM, ou un lien YouTube ou Vimeo. En présentation : K lance ou arrête, M coupe le son, ⛶ agrandit. Exporter → « Présentation web » crée un dossier qui marche sans Typhiv.",
      "Exporter : PDF (où vous voulez, ou dans build/), images PNG ou SVG, une par page.",
      "Convertir vers Office : ⬇ Exporter → « PowerPoint, Word ou Excel… ». PowerPoint : textes modifiables, ou diapositives identiques au PDF. Word : texte, tableaux, notes et formules modifiables, dans une mise en page simple. Excel : chaque tableau dans sa feuille.",
      "Importer un document (page d'accueil ou menu « Dossier ») : Word, PowerPoint, Excel, PDF ou LaTeX devient un nouveau projet Typst, comme l'original ou avec une mise en page propre. Un bilan dit ce qu'il faut vérifier. Tout se fait sur votre ordinateur.",
    ] },
  ] },
  { id: "offline", title: "Sans Internet", body: [
    "Typhiv fonctionne hors ligne : édition, aperçu, export, orthographe, versions Git locales. Seuls GitHub, la grammaire en ligne et le téléchargement des paquets Typst demandent une connexion.",
    "Avant un voyage : Outils → « Paquets Typst hors ligne » → « Paquets utilisés par ce projet ». Si tout est déjà téléchargé, Typhiv vous le dit : rien d'autre à faire.",
  ] },
  { id: "zotero", title: "Utiliser Zotero", body: [
    "Dans Zotero, installez l'extension Better BibTeX, clic droit sur votre collection → « Exporter la collection… » → format « Better BibTeX », cochez « Garder à jour », et enregistrez le fichier sous le nom refs.bib dans le dossier de votre projet.",
    "À chaque nouvelle source ajoutée dans Zotero, le fichier se met à jour ; Typhiv le relit dès que vous revenez dans sa fenêtre. Le panneau Bibliographie montre alors toutes vos clés (@clé).",
  ] },
];

const GROUPS = ["Général", "Projet", "Éditeur", "Affichage"];

function Shortcuts() {
  const prefs = useStore((s) => s.settings.prefs);
  const o = readOverrides(prefs);
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-dim">Voici les raccourcis actuels. Pour en changer : Réglages → Raccourcis. Les snippets peuvent aussi avoir le leur (panneau Snippets).</p>
      {GROUPS.map((g) => (
        <div key={g}>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-dim">{g}</div>
          {ACTIONS.filter((a) => a.group === g).map((a) => (
            <div key={a.id} className="flex items-center gap-2 border-b border-line/50 py-1"><span className="flex-1">{a.label}</span><kbd className="rounded bg-raise px-1.5 py-0.5 font-mono text-[11px]" data-no-i18n>{pretty(comboOf(a, o))}</kbd></div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function HelpModal({ onClose }: { onClose: () => void }) {
  const [sel, setSel] = useState(TOPICS[0]!.id);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const isKeys = sel === "keys";
  const topic = TOPICS.find((t) => t.id === sel) ?? TOPICS[0]!;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex h-[78vh] w-[820px] max-w-[95vw] flex-col rounded-lg border border-line bg-pane p-5 shadow-2xl" role="dialog" aria-label="Comment ça marche">
        <div className="mb-3 flex items-center"><h2 className="text-[15px] font-semibold">Comment ça marche</h2><Btn kind="ghost" className="ml-auto" onClick={onClose}>Fermer</Btn></div>
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent px-3 py-2 text-[13px]">
          <span className="min-w-0 flex-1"><b>Le guide complet</b> <span className="text-dim">Tout ce que fait Typhiv, avec des images et des exemples, dans un PDF à lire ici ou à télécharger.</span></span>
          <Btn kind="primary" onClick={() => useStore.setState({ modal: { type: "guide" } })}>📖 Ouvrir le guide</Btn>
          <Btn title="Votre navigateur télécharge la vidéo depuis GitHub (195 Mo) : il faut internet" onClick={() => void openExternal(VIDEO_URL)}>🎬 Voir la vidéo (10 min)</Btn>
        </div>
        <div className="flex min-h-0 flex-1 gap-4">
          <nav className="w-52 shrink-0 space-y-0.5 overflow-auto">
            {[...TOPICS.map((t) => [t.id, t.title] as const), ["keys", "Raccourcis"] as const].map(([id, title]) => <button key={id} onClick={() => setSel(id)} className={cx("w-full rounded px-2 py-1.5 text-left text-[13px]", sel === id ? "bg-raise text-fg" : "text-dim hover:bg-raise/60 hover:text-fg")}>{title}</button>)}
          </nav>
          <div className="min-w-0 flex-1 overflow-auto pr-1">
            <h3 className="mb-2 text-[14px] font-semibold">{isKeys ? "Raccourcis" : topic.title}</h3>
            {isKeys ? <Shortcuts /> : (
              <div className="space-y-2 text-[13px]">
                {topic.body.map((b, i) => typeof b === "string"
                  ? <p key={i} className="text-dim">{b}</p>
                  : <ul key={i} className={cx("space-y-1.5 pl-5", topic.id === "start" ? "list-decimal" : "list-disc")}>{b.steps.map((s, j) => <li key={j}>{s}</li>)}</ul>)}
              </div>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          <Btn onClick={() => { onClose(); useStore.setState({ tour: 0 }); }}>Revoir la visite guidée</Btn>
          <Btn onClick={() => void openLog()} title="Fichier à m'envoyer en cas de problème">Afficher le journal d'erreurs</Btn>
          <Btn kind="primary" onClick={() => void reportProblem()} title="Ouvre un mail déjà rempli avec les informations utiles">Un souci ? Écrire à <span data-no-i18n>{SUPPORT_EMAIL}</span></Btn>
          <Btn kind="ghost" onClick={() => void openExternal("https://typst.app/docs")}>Documentation de Typst</Btn>
        </div>
      </div>
    </div>
  );
}
