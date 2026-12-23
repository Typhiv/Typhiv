#import "../outils.typ": *
#import "../schemas.typ": *

= Comments and review

== Comments in the text

A comment starts with `//`: it is *invisible in the PDF*. Typhiv turns it into a review tool.

```typ
// TODO: check this date
// @Marie: to rephrase, it's a bit long
```

The *Comments* panel (#touche[Ctrl] + #touche[Shift] + #touche[C]) gathers them, and updates while you type:

- *To do*: the ones aimed at you; *TODO*: the things to do; *Others*; *All*.
- A click on a comment takes you to its line.
- Type `// @` to choose a person: your contacts, the members of your teams and the project's authors.
  When Marie receives your version, *her bell 🔔 tells her*. Any other "`@word`" stays a simple comment.
- #bouton[My nicknames…]: the names under which people can mention you.
- #bouton[🧹 Clean up before publishing…]: removes the review comments before you hand in the document.

== Suggesting a correction to a colleague

Do you want to correct a colleague's text *without touching it*? Select the passage, then
#bouton[✎ Suggest a correction…] (Comments panel, or right-click if the AI assistant is turned on).

#schema-processus(([You suggest], [It leaves with your version], [The author accepts or declines]), couleurs: "vert", largeur: 4.2cm)

The author sees the old text *in red* and the new one *in green*, and decides for each correction. Suggestions travel with the Git versions
(one small file per correction, in the project's `.typhive/relecture/` folder).

#savoir[Everyone needs Typhiv 0.5.2 or later to see the suggestions.]

== Having the AI review the document

#bouton[✨ Have the AI review the document…] (AI assistant turned on): the AI reads the *whole document*, part by part, and points out:

- sentences that cannot be understood;
- passages out of context;
- problems of logic;
- contradictions.

Each remark appears *as soon as it is found*: you can start reading while the AI goes on.

It deals with *neither spelling nor style*. Its remarks stay on your computer; you decide on each one, and nothing changes without *Accept*.
