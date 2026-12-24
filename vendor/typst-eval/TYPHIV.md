Copie de `typst-eval` 0.15.1 (https://github.com/typst/typst, licence Apache 2.0, The Typst Project Developers).

Un seul ajout, marqué « Typhiv » dans `src/lib.rs` et `src/code.rs` : l'interrupteur `STOP`, lu avant chaque expression, pour pouvoir
arrêter un document qui dévore la mémoire (voir `crates/typhive-core/src/guard.rs`). Rien d'autre n'est changé.

Quand Typst est mis à jour : recopier la nouvelle version du même nom et remettre ces deux ajouts (le test `memoire` le vérifie).
