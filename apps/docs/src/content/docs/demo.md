---
title: "See a history change"
description: "Here's what Refract finds in a short page history: a sentence that was reworded, a reference that was removed, and some text that came back."
---

Here's what Refract finds in a short page history: a sentence that was reworded, a reference that was removed, and some text that came back. The page is fictional, with five revisions about a place called Rivergate Library, but the results are real output. You don't need to install anything to follow along.

![A fictional library history: hours change from six to eight, a reference disappears, and free-printing text returns](../core-onboarding.svg)

| What happened | Where to look |
|-------------|-----------------|
| Wording changed | The closing time goes from six to eight |
| Reference removed | The reference for the opening hours is gone |
| Text returned | The sentence about free printing comes back after being removed |

On a real page, you'd decide which of these matter to you.

## See the full output

- [The sample's events](https://github.com/zz-plant/refract/blob/main/docs/examples/sample-events.ndjson), with the text, revision IDs, and the facts behind each one.
- [The five made-up revisions](https://github.com/zz-plant/refract/blob/main/packages/cli/src/onboarding-sample.ts) they came from.
- [A saved review report](https://github.com/zz-plant/refract/blob/main/docs/examples/review.md), with the changes still waiting for review and how to mark them reviewed.
- [Real changes from the Pluto and Bitcoin articles](https://github.com/zz-plant/refract/blob/main/docs/example-output.md), with links to each revision.
- [A multi-year audit script](https://github.com/zz-plant/refract/blob/main/examples/07-longitudinal-multi-year-audit.ts) that goes through every revision's metadata, pairs up reverts without naming editors, and sorts citations by type, with DOIs and ISBNs.

## Try it yourself

[Try Refract on a Wikipedia page](https://zz-plant.github.io/refract/try/) shows what the last ten edits changed on any page you name, in your browser.

[Review changes to wiki pages you rely on](../../../../../docs/review.md) takes you through this sample offline, from the first report to marking it reviewed and checking again. [Quick start](quickstart.md) uses two real Bitcoin revisions.
