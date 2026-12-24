#import "../outils.typ": *
#import "../schemas.typ": *

= Settings

#touche[Ctrl] + #touche[,] or the gear at the bottom left. The settings are arranged in tabs.

#ecran("images-en/reglages.jpg", [The Settings window, General tab.], largeur: 85%)

== General

#tableau(titres: ([Setting], [Effect]),
  ([Autosave], [Files are saved by themselves while you type.]),
  ([Local mode], [Hides Git and GitHub if you work alone.]),
  ([Automatic backups], [A copy of the project every 10 minutes; the last 20 are kept.]),
  ([Names under the icons], [Shows or hides the panel names in the left bar.]),
  ([Code hover help], [Typst's documentation when hovering over a function.]),
  (["/" menu], [Turns on the insertion menu.]),
  ([Wheel in presentations], [Unticked: the wheel no longer changes pages in full screen. #touche[Ctrl] + wheel still zooms.]),
  ([Automatic versions], [No, or every 5, 15, 30 minutes, every hour (on the computer only).]),
  ([Stay signed in to GitHub], [From 1 day to no limit; 6 months by default.]),
  ([GitHub templates], [Template repositories to add ("owner/repository", one per line), and Typhiv's official templates.]),
  ([Online grammar], [LanguageTool, off by default ("Spelling" chapter).]),
  ([Sync button], [Adds "Sync" (fetch then send) to the Versions panel.]),
  ([Error log], [Opens the file to attach when you report a problem.]),
)

== Language and spelling

Application language (*French, English, German*), underlining of mistakes, default language of texts, automatic correction
of obvious mistakes (off to begin with), built-in dictionaries, and your *added words* for each language ("All my projects" or "This project").

== Shortcuts

All shortcuts can be changed: click a shortcut and type the new combination. #bouton[Reset everything to default] undoes everything.
The full list is in the "Keyboard shortcuts" chapter.

== AI assistant

Turning it on, choice of service, key, model, steps, internet ("The AI assistant" chapter).

== Appearance

*Dark* or *light* theme (#touche[Ctrl] + #touche[Alt] + #touche[T], or the moon at the bottom left). The preview stays white like paper.
