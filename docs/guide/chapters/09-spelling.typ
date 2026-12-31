#import "../outils.typ": *
#import "../schemas.typ": *

= Spelling and grammar

== Spelling, offline

Spelling is checked *while you write*, without internet: the *French, English and German* dictionaries are built in.
Only the text is checked, not the code.

- Misspelled words are *underlined with purple dots* (grammar in blue). Red is only for errors that stop the document from compiling. *Right-click* (or click) a word: suggested corrections, ignore, add to dictionary.
- The *language* follows your document: `#set text(lang: "en")`. Without that, the one from the Settings is used.
- The *Spelling* panel (#touche[Ctrl] + #touche[Shift] + #touche[L]) lists the mistakes in the open file; a click takes you there.
- *abc* next to a file (Files panel) leaves it out of the check: useful for code appendices or a quotation in another language.

== Your dictionary

In *Settings → Language and spelling*, each language (FR, EN, DE) has its list of added words:

- *All my projects*: the words stay on this computer;
- *This project*: the words are kept in the project's `.typhive-dictionary.json` file, and *follow the project on GitHub* (your colleagues benefit too).

#astuce[*Automatic correction* of obvious mistakes while typing exists, but it is off to begin with: turn it on in Settings → Language and spelling.]

== Grammar (online, optional)

Agreement, conjugation, punctuation: tick *Also check grammar (online)* in Settings → General. It uses the
*LanguageTool* service over the internet: the text of your document (without the code) is sent to it.

#attention[Avoid this for a confidential document. You can also enter your own LanguageTool server.]
