import { describe, expect, it } from "vitest";
import { documentFormatOf, normalizeDocument } from "../document-format.js";

describe("documentFormatOf", () => {
  it("reads the format from the name, ignoring a trailing .gz", () => {
    expect(documentFormatOf("2026-01-10.html")).toBe("html");
    expect(documentFormatOf("page.HTM.gz")).toBe("html");
    expect(documentFormatOf("docs/policy.md")).toBe("markdown");
    expect(documentFormatOf("notes.txt")).toBe("text");
    expect(documentFormatOf("Article.wiki")).toBe("wikitext");
    expect(documentFormatOf("Makefile")).toBe("wikitext");
  });
});

describe("normalizeDocument: HTML", () => {
  const page = `<!doctype html><html><head><title>T</title><style>p{}</style></head><body>
<nav><a href="/">Home</a></nav>
<h1>Bridge guidance</h1>
<p>The bridge is <a href="/x">inspected</a> every year.</p>
<!-- build 42 -->
<h2>Closures &amp; detours</h2>
<p>Announced two weeks ahead&nbsp;&mdash; by post.</p>
<ul><li>Detour via Main St.</li><li>Ferry</li></ul>
<script>track()</script>
</body></html>`;

  it("writes headings as sections and list items as list items, dropping what a reader does not see", () => {
    expect(normalizeDocument(page, "html")).toBe(
      [
        "= Bridge guidance =",
        "",
        "The bridge is inspected every year.",
        "",
        "== Closures & detours ==",
        "",
        "Announced two weeks ahead — by post.",
        "",
        "* Detour via Main St.",
        "* Ferry",
        "",
      ].join("\n"),
    );
  });

  it("leaves &amp;, &lt; and &gt; in prose for the analyzers to decode once", () => {
    // Decoded here, the escaped tag in the page's text would reach the
    // analyzers as a real <ref> tag.
    expect(normalizeDocument("<p>Write &lt;ref&gt; and &amp;lt; as text.</p>", "html")).toBe(
      "Write &lt;ref&gt; and &amp;lt; as text.\n",
    );
    expect(normalizeDocument("<h2>A &amp;amp; B</h2>", "html")).toBe("== A &amp; B ==\n");
  });

  it("keeps no = inside a heading, which would end it early", () => {
    expect(normalizeDocument("<h3>x = y</h3>", "html")).toBe("=== x y ===\n");
  });

  it("gives the same bytes for CRLF and LF input", () => {
    expect(normalizeDocument(page.replace(/\n/g, "\r\n"), "html")).toBe(normalizeDocument(page, "html"));
  });
});

describe("normalizeDocument: Markdown", () => {
  it("converts headings, lists and inline marks and drops front matter", () => {
    const md = [
      "---",
      "title: Policy",
      "---",
      "# Data policy",
      "",
      "We keep logs for **30 days**. See [the notice](https://ex.org/n) and `docs`.",
      "",
      "Access",
      "------",
      "",
      "- Staff only",
      "  - Audited",
      "1. First",
      "",
      "> Quoted _text_.",
      "",
      "[n]: https://ex.org/n",
    ].join("\n");
    expect(normalizeDocument(md, "markdown")).toBe(
      [
        "= Data policy =",
        "",
        "We keep logs for 30 days. See the notice and docs.",
        "",
        "== Access ==",
        "",
        "* Staff only",
        "** Audited",
        "# First",
        "",
        "Quoted text.",
        "",
      ].join("\n"),
    );
  });

  it("does not read a heading or a list inside a code fence", () => {
    expect(normalizeDocument("Intro.\n\n```\n# not a heading\n- not a list\n```\n", "markdown")).toBe(
      "Intro.\n\n# not a heading\n- not a list\n",
    );
  });

  it("leaves snake_case and multiplication alone", () => {
    expect(normalizeDocument("Set max_retry_count to 2*3*4.", "markdown")).toBe("Set max_retry_count to 2*3*4.\n");
  });
});

describe("normalizeDocument: wikitext and plain text", () => {
  it("keeps their content, with one line ending and no byte-order mark", () => {
    expect(normalizeDocument("﻿== A ==\r\nText.\r\n", "wikitext")).toBe("== A ==\nText.\n");
    expect(normalizeDocument("Line one.\r\nLine two.", "text")).toBe("Line one.\nLine two.");
  });
});

describe("normalizeDocument: markup that removal puts back together", () => {
  // A single pass removed "<b>" from "<<b>script>" and left "<script>", and removed "<!---->"
  // from "<!-<!---->-" and left "<!--" (CodeQL js/incomplete-multi-character-sanitization).
  const nested = "a <<b>script>alert(1)<</b>/script> b <!-<!---->- c <scr<i>ipt>x";
  const LEFTOVER_MARKUP = /<\/?[a-zA-Z][^>]*>|<!--|--!?>/;

  it("leaves no tag or comment marker in HTML", () => {
    const out = normalizeDocument(`<p>${nested}</p>`, "html");
    expect(out).not.toMatch(LEFTOVER_MARKUP);
    expect(out).toContain("alert(1)");
  });

  it("leaves no tag or comment marker in Markdown", () => {
    const out = normalizeDocument(nested, "markdown");
    expect(out).not.toMatch(LEFTOVER_MARKUP);
    expect(out).toContain("alert(1)");
  });

  it('removes a comment that ends "--!>", as HTML parsers end it', () => {
    expect(normalizeDocument("<p>a <!-- hidden --!> b</p>", "html")).toBe("a b\n");
    // Rejoined into an opener that never closes, it hides the rest, as a browser would.
    const out = normalizeDocument("<p>a <!-<!-- x --!>- b</p>", "html");
    expect(out).toBe("a\n");
    expect(out).not.toMatch(LEFTOVER_MARKUP);
  });

  it("keeps a lone angle bracket in prose", () => {
    expect(normalizeDocument("<p>if a < b then</p>", "html")).toBe("if a < b then\n");
  });
});
