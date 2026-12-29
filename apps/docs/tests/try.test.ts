// The page that runs Refract on a Wikipedia page in the reader's browser.
import { createHash as nodeHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Revision } from "../../../packages/evidence-graph/src/index";
import { createHash } from "../src/scripts/browser-crypto";
import {
	byEdit,
	findEvents,
	fromHash,
	MAX_EDITS,
	readAnswer,
	readTitle,
	requestUrl,
	sourceName,
	toHash,
} from "../src/scripts/try-page";
import { REPO_DIR } from "./site";

// The analyzers get the same hashing here as in a reader's browser.
vi.mock("node:crypto", async (original) => ({
	...(await original<typeof import("node:crypto")>()),
	createHash: vi.fn((await import("../src/scripts/browser-crypto")).createHash),
}));
const { createHash: realHash } =
	await vi.importActual<typeof import("node:crypto")>("node:crypto");

const example = (name: string) =>
	readFileSync(join(REPO_DIR, "docs/examples", name), "utf-8");

describe("hashing in the browser", () => {
	it("agrees with node:crypto at every length around a block, and outside ASCII", () => {
		const texts = [
			...Array.from({ length: 200 }, (_, n) => "a".repeat(n)),
			"Плутон — 冥王星 — 🪐\u0000é",
			"x".repeat(100_000),
		];
		for (const algorithm of ["sha1", "sha256"])
			for (const text of texts)
				expect(createHash(algorithm).update(text).digest("hex")).toBe(
					realHash(algorithm).update(text).digest("hex"),
				);
	});
});

describe("findEvents", () => {
	it("gives the events, and the event IDs, that the command line gives", () => {
		vi.mocked(nodeHash).mockClear();
		for (const page of ["pluto", "bitcoin"]) {
			const saved = JSON.parse(example(`${page}-revisions.json`)) as Array<{
				from: number;
				to: number;
				revisions: Revision[];
			}>;
			const ids = saved.flatMap(({ revisions }) =>
				findEvents(revisions).map(({ eventId }) => eventId),
			);
			const captured = example(`${page}-events.ndjson`)
				.trim()
				.split("\n")
				.map((line) => (JSON.parse(line) as { eventId: string }).eventId);
			expect(captured.length).toBeGreaterThan(0);
			expect(ids).toEqual(expect.arrayContaining(captured));
		}
		expect(nodeHash).toHaveBeenCalled();
	});
});

describe("readTitle", () => {
	it("takes a title, or a page's address on any Wikipedia", () => {
		expect(readTitle("  Pluto ", "en")).toEqual({ wiki: "en", title: "Pluto" });
		expect(
			readTitle("https://ja.wikipedia.org/wiki/%E5%9C%B0%E7%90%83", "en"),
		).toEqual({ wiki: "ja", title: "地球" });
		expect(
			readTitle("https://en.m.wikipedia.org/wiki/Tesla,_Inc.#History", "de"),
		).toEqual({ wiki: "en", title: "Tesla, Inc." });
		expect(
			readTitle(
				"https://zh-min-nan.wikipedia.org/w/index.php?title=A&oldid=1",
				"en",
			),
		).toEqual({ wiki: "zh-min-nan", title: "A" });
	});

	it("refuses other sites, several titles at once, and a wiki that isn't a language", () => {
		for (const text of [
			"",
			"Pluto|Earth",
			"<b>",
			"https://example.org/wiki/Pluto",
			"https://en.wikipedia.org.example.org/wiki/Pluto",
			"https://en.wikipedia.org/wiki/%E0%A4%A",
			"https://en.wikipedia.org/",
		])
			expect(readTitle(text, "en")).toBeUndefined();
		for (const wiki of ["", "evil.example/", "en.wikipedia.org", "EN"])
			expect(readTitle("Pluto", wiki)).toBeUndefined();
	});
});

describe("a shared link", () => {
	it("comes back as the same search", () => {
		const search = { wiki: "fr", title: "Où & quand ?", from: 10, to: 20 };
		expect(fromHash(toHash(search))).toEqual(search);
		expect(fromHash("#wiki=en&title=Pluto&from=x&to=2")).toEqual({
			wiki: "en",
			title: "Pluto",
		});
		expect(fromHash("#how-it-works")).toBeUndefined();
	});
});

describe("requestUrl", () => {
	it("asks one Wikipedia for a few revisions, without editors' names", () => {
		const url = new URL(requestUrl({ wiki: "de", title: "Erde" }));
		expect(url.origin).toBe("https://de.wikipedia.org");
		expect(url.searchParams.get("rvlimit")).toBe(String(MAX_EDITS + 1));
		expect(url.searchParams.get("origin")).toBe("*");
		expect(url.searchParams.get("rvprop")?.split("|")).not.toContain("user");
	});

	it("keeps the limit on a shared range", () => {
		const { searchParams } = new URL(
			requestUrl({ wiki: "en", title: "Pluto", from: 5, to: 99 }),
		);
		expect(searchParams.get("rvstartid")).toBe("99");
		expect(searchParams.get("rvendid")).toBe("5");
		expect(searchParams.get("rvlimit")).toBe(String(MAX_EDITS + 1));
	});
});

describe("reading Wikipedia's answer", () => {
	const revision = (revid: number, content?: string) => ({
		revid,
		timestamp: `2026-12-0${revid}T00:00:00Z`,
		slots: { main: content === undefined ? { texthidden: true } : { content } },
	});
	const answer = (revisions: ReturnType<typeof revision>[]) => ({
		query: { pages: [{ pageid: 1, title: "Library", revisions }] },
	});

	it("tells a missing page from an error", () => {
		expect(
			readAnswer({ query: { pages: [{ title: "Nope", missing: true }] } }),
		).toBeUndefined();
		expect(() => readAnswer({ error: { code: "badrevids" } })).toThrow(
			"badrevids",
		);
	});

	it("lists each edit's changes, newest first", () => {
		const revisions = readAnswer(
			answer([
				revision(
					3,
					"The library is open until eight every weekday of the year.<ref>{{cite web|url=https://example.org/hours|title=Opening hours}}</ref> [[Books]] can be borrowed.",
				),
				revision(
					2,
					"The library is open until eight every weekday of the year. Books can be borrowed.",
				),
				revision(
					1,
					"The library is open until six every weekday of the year. Books can be borrowed.",
				),
			]),
		) as Revision[];
		const [latest, first] = byEdit(revisions, findEvents(revisions));
		expect([latest.from, latest.to, first.from, first.to]).toEqual([
			2, 3, 1, 2,
		]);
		expect(first.lines).toEqual([
			expect.objectContaining({
				label: "Sentence reworded",
				section: "(lead)",
			}),
		]);
		expect(first.lines[0].parts.filter(({ op }) => op !== "same")).toEqual([
			{ op: "del", text: " six" },
			{ op: "add", text: " eight" },
		]);
		expect(latest.lines).toContainEqual({
			label: "Source added",
			section: expect.any(String),
			parts: [{ op: "add", text: "Opening hours (example.org)" }],
		});
		expect(latest.also).toContain("1 link added");
	});

	it("compares nothing with a revision whose text is hidden", () => {
		const revisions = readAnswer(
			answer([revision(3, "One."), revision(2), revision(1, "One.")]),
		) as Revision[];
		expect(
			byEdit(revisions, findEvents(revisions)).flatMap((e) => e.lines),
		).toEqual([]);
	});
});

describe("sourceName", () => {
	it("gives a reference's title and site, or its text", () => {
		expect(
			sourceName(
				"<ref>{{Cite web |url=https://www.example.org/a |title= A page }}</ref>",
			),
		).toBe("A page (example.org)");
		expect(sourceName("<ref>[http://example.org/faq The FAQ]</ref>")).toBe(
			"The FAQ",
		);
		expect(sourceName('<ref name="x" />')).toBe("a named reference");
	});
});
