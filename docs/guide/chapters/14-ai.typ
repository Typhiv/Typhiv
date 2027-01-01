#import "../outils.typ": *
#import "../schemas.typ": *

= The AI assistant (optional)

Typhiv can ask an artificial intelligence for help: fix mistakes, rephrase, translate, explain an error,
write a table, review the whole document… The assistant is *off to begin with*: nothing is sent anywhere until you turn it on.

== The assistant's three rules

#schema-blocs(([It only reads the text files of the open project], [Nothing changes without "Accept"], [Each suggestion is checked: it compiles]),
  couleurs: "vert", colonnes: 3, largeur: 4.6cm, hauteur: 1.6cm)

== Turning it on

#etapes(
  [*Settings → AI assistant* → tick *Turn on the AI assistant*.],
  [Choose a *service* in the list (see the table). The recommended ones and yours are at the top, the rest under *Other services*. “Ready” appears when the service accepts your key (Typhiv asks it, without sending anything from your project). “Settings”: something is missing; a click opens the settings of that service.],
  [Paste your *key* (given for free by most services): it is kept in the computer's *secure keychain*, never in your projects.],
  [The *Assistant* button appears in the left bar.],
)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Type of service*], [*Examples*]),
  [Free, online], [Google Gemini, OpenRouter, Groq, NVIDIA; or the "copy and paste" mode with an AI's website, without any key.],
  [Free, on your computer], [Ollama, LM Studio: nothing leaves the computer (a powerful computer is needed).],
  [Paid], [Claude, OpenAI, DeepSeek, Mistral, Grok, Cerebras, and any OpenAI-compatible service.],
)

Options in the same tab: choice of *model*, *step-by-step* mode (the AI consults the project in several goes, 12 at most), access to the *internet*
(Typst documentation, Universe, forum; any other site asks for your permission), automatic *light model* for simple questions, *live* answers.

== The Assistant panel

#grid(columns: (44%, 1fr), gutter: 1.2em,
  ecran("images-en/panneau-assistant.jpg", [The Assistant panel.]),
  [
    - At the top, the list of *conversations* (a new one per topic).
    - *Cards* for frequent requests: *Fix mistakes*, *Improve this text*, *Review the whole document*, *Explain the error*.
    - *What the AI reads*: the whole project, the open file, or the files you choose.
    - 📎 attach a PDF or an image (an assignment, a marking scheme, a photo of a board);
      👁 show a page of the preview;
      🐞 Typst debugging mode.
    - If the files to read are long, a message *warns* you before sending.
    - *Changing AI*: click the name of the service, at the very bottom. ⚙, next to it, sets its key and model. This choice applies to the open project, and the conversation continues.
    - A stop button cuts off an answer that is too long.
    - #bouton[Write this project's instructions for the AI] creates the file `consignes-ia.md`: "use British English", "internship report style"… They are attached to every question.
  ],
)

== Suggestions

The AI never changes your files directly. It *suggests*: the old text in red, the new one in green, right in the editor.

#ecran("images/ia.png", [A suggestion from the AI, to accept or decline (screenshot in French).])

- #bouton[Accept] or #bouton[Decline] each suggestion, or *all* of them at once.
- *See before accepting*: leave the mouse on the green passage, or click #bouton[👁 See the result]. The page appears as it would look; nothing has been changed yet.
- An accepted suggestion can be *undone* afterwards.
- Typhiv *compiles each suggestion before showing it to you*. If it breaks the document, the AI must redo it; otherwise it is removed.
- Vague request (“make it look nice”): the AI first asks a question, with answers to click. You can also write your own.
- *Details*, below the answer: the model used, the time taken, what the AI looked at and the errors met.
- An answer written in LaTeX instead of Typst is asked for again.
- If the AI wants to read a file you have not allowed, or an old version, it *asks*: #bouton[Allow] / #bouton[Decline].

#savoir[With a free service that is slow or overloaded, Typhiv starts a second model of the same service after 10 seconds, and keeps the first one to answer.
  With a paid service, never two requests without your agreement.]

== Reporting an answer

Each answer has a button to *report* it (shocking, false or dangerous content).

#attention[What you send to an online service is handled by that service, under its own rules. For a confidential document, prefer Ollama or LM Studio.]

#pasteste[Gemini and NVIDIA have been tried for real. Claude, OpenAI, Groq, OpenRouter, Ollama and the others have only been tried against an imitation.]
