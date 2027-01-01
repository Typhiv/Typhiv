// DEMONSTRATION: everything the template can do, to copy into your chapters.
// The content is in the starter/ folder: fr.typ, en.typ or de.typ, depending on
// "language" in settings/name.typ. Your own report is written in main.typ.
#import "layout/0_lib.typ": *

// Appendices: declared here, but displayed ONLY if they are cited in the text
// (e.g. @ann:reference1). Same principle as the acronyms.
#show: draft-report(appendices-content: [
  #pdf("example.pdf", "Exemple 1", start: 2, end: 3, label: <ann:reference1>)
  #pdf("example.pdf", "Exemple 2", start: 1, end: 1, label: <ann:reference2>)
])

#include "starter/" + config.language + ".typ"
