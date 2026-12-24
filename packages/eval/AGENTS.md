# eval — Agent Instructions

Checks Refract's events against labeled examples: `refract eval` runs it.

- **Labels come from outside Refract.** Each one in `src/ground-truth.ts` records something people decided in public, such as a closed discussion or a page protection, with a link to a fixed revision (`oldid=`) or a log entry (`logid=`). Read the source before you write or change a label. Never write one from Refract's own output.
- **A failing case is a finding.** Fix the analyzer or explain the miss. Don't loosen the tolerance to make it pass.
- **`refract eval` reads each page as it is today.** It doesn't use a case's `revisionRange` yet, so a result can change because the page did.
- **Running it against real pages needs access to Wikipedia.** The unit tests don't.
