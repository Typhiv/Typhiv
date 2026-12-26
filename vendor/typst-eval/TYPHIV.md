Copy of `typst-eval` 0.15.1 (https://github.com/typst/typst, Apache 2.0 licence, The Typst Project Developers).

A single addition, marked "Typhiv" in `src/lib.rs` and `src/code.rs`: the `STOP` switch, read before each expression, to be able to
stop a document that eats up the memory (see `crates/typhive-core/src/guard.rs`). Nothing else is changed.

When Typst is updated: copy the new version of the same name and put these two additions back (the `memoire` test checks it).
