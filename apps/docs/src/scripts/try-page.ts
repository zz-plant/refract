// What the "Try it on a page" page does, apart from the page itself: read a
// title or address someone typed, ask Wikipedia for a few revisions, and run
// Refract's own analyzers over them. No server of ours is involved. The
// browser asks Wikipedia directly, once per search, for at most MAX_EDITS + 1
// revisions, and leaves editors' names out of what it asks for.
import {
	annotateEvents,
	buildRevisionEvents,
	wordDiff,
} from "@refract-org/analyzers";
import {
	createEventIdentity,
	type EvidenceEvent,
	type Revision,
} from "@refract-org/evidence-graph";

export const MAX_EDITS = 10;

export interface Search {
	/** The language edition: the "en" of en.wikipedia.org. */
	wiki: string;
	title: string;
	/** First and last revision, in a link someone shared. */
	from?: number;
	to?: number;
}

const WIKI = /^[a-z]{2,12}(?:-[a-z]{2,12}){0,2}$/;

/** A title, or the address of a Wikipedia page, as typed or pasted. */
export function readTitle(input: string, wiki: string): Search | undefined {
	const text = input.trim();
	if (/^https?:\/\//i.test(text)) {
		let url: URL;
		try {
			url = new URL(text);
		} catch {
			return undefined;
		}
		const host = url.hostname.match(/^([a-z-]+)\.(?:m\.)?wikipedia\.org$/);
		if (!host || !WIKI.test(host[1])) return undefined;
		let title = url.searchParams.get("title") ?? "";
		if (url.pathname.startsWith("/wiki/")) {
			try {
				title = decodeURIComponent(url.pathname.slice("/wiki/".length));
			} catch {
				return undefined;
			}
		}
		title = title.replaceAll("_", " ").trim();
		return title ? { wiki: host[1], title } : undefined;
	}
	// A title can't hold these. "|" would ask for several pages at once.
	if (!text || text.length > 255 || /[|#<>[\]{}]/.test(text)) return undefined;
	return WIKI.test(wiki) ? { wiki, title: text } : undefined;
}

/** The part of the address after "#", which browsers don't send to the site. */
export function toHash({ wiki, title, from, to }: Search): string {
	const params = new URLSearchParams({ wiki, title });
	if (from && to) {
		params.set("from", String(from));
		params.set("to", String(to));
	}
	return `#${params}`;
}

export function fromHash(hash: string): Search | undefined {
	const params = new URLSearchParams(hash.replace(/^#/, ""));
	const search = readTitle(params.get("title") ?? "", params.get("wiki") ?? "");
	if (!search) return undefined;
	const [from, to] = ["from", "to"].map((name) => Number(params.get(name)));
	return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from && to
		? { ...search, from, to }
		: search;
}

export function requestUrl({ wiki, title, from, to }: Search): string {
	const params = new URLSearchParams({
		action: "query",
		prop: "revisions",
		titles: title,
		rvprop: "ids|timestamp|comment|content|flags|size",
		rvslots: "main",
		rvlimit: String(MAX_EDITS + 1),
		format: "json",
		formatversion: "2",
		// Lets any site's page read the answer, as an anonymous reader.
		origin: "*",
	});
	if (from && to) {
		params.set("rvstartid", String(to));
		params.set("rvendid", String(from));
	} else params.set("redirects", "1");
	return `https://${wiki}.wikipedia.org/w/api.php?${params}`;
}

interface ApiAnswer {
	error?: { code?: string };
	query?: {
		pages?: Array<{
			pageid?: number;
			title: string;
			missing?: boolean;
			invalid?: boolean;
			revisions?: Array<{
				revid: number;
				parentid?: number;
				timestamp: string;
				comment?: string;
				size?: number;
				minor?: boolean;
				slots?: { main?: { content?: string; texthidden?: boolean } };
			}>;
		}>;
	};
}

/** The answer's revisions, oldest first; undefined when there is no such page. */
export function readAnswer(answer: ApiAnswer): Revision[] | undefined {
	if (answer.error) throw new Error(answer.error.code ?? "unknown");
	const page = answer.query?.pages?.[0];
	if (!page?.pageid || page.missing || page.invalid) return undefined;
	const { pageid: pageId, title: pageTitle } = page;
	return (page.revisions ?? [])
		.map((raw) => ({
			revId: raw.revid,
			parentId: raw.parentid,
			contentAvailable: typeof raw.slots?.main?.content === "string",
			pageId,
			pageTitle,
			timestamp: raw.timestamp,
			comment: raw.comment ?? "",
			content: raw.slots?.main?.content ?? "",
			size: raw.size ?? 0,
			minor: raw.minor ?? false,
		}))
		.sort(
			(a, b) => a.timestamp.localeCompare(b.timestamp) || a.revId - b.revId,
		);
}

/** The events `refract analyze --depth detailed` finds between these revisions, with the same IDs. */
export function findEvents(revisions: Revision[]): EvidenceEvent[] {
	const events = annotateEvents(buildRevisionEvents(revisions), revisions);
	for (const event of events) event.eventId = createEventIdentity(event);
	return events;
}

export interface Line {
	label: string;
	section: string;
	parts: Array<{ op: "same" | "del" | "add"; text: string }>;
}
export interface Edit {
	from: number;
	to: number;
	timestamp: string;
	lines: Line[];
	/** What changed besides sentences and sources, such as "2 links added". */
	also: string[];
}

const LABELS: Partial<Record<EvidenceEvent["eventType"], string>> = {
	sentence_first_seen: "Sentence added",
	sentence_modified: "Sentence reworded",
	sentence_removed: "Sentence removed",
	sentence_reintroduced: "Sentence put back",
	citation_added: "Source added",
	citation_removed: "Source removed",
	citation_replaced: "Source changed",
};
const ALSO: Partial<Record<EvidenceEvent["eventType"], [string, string]>> = {
	revert_detected: ["undid an earlier edit", "undid earlier edits"],
	section_reorganized: ["section changed", "sections changed"],
	wikilink_added: ["link added", "links added"],
	wikilink_removed: ["link removed", "links removed"],
	category_added: ["category added", "categories added"],
	category_removed: ["category removed", "categories removed"],
	template_added: ["template added", "templates added"],
	template_removed: ["template removed", "templates removed"],
	template_parameter_changed: [
		"template setting changed",
		"template settings changed",
	],
};

/** A reference as something to read: its title, or its site, or its own text. */
export function sourceName(reference: string): string {
	const title = reference.match(/\|\s*title\s*=\s*([^|}]+)/i)?.[1].trim();
	const site = reference.match(/https?:\/\/(?:www\.)?([^/\s|\]}<]+)/i)?.[1];
	if (title) return site ? `${title} (${site})` : title;
	const text = reference
		.replace(/<ref[^>]*\/>|<\/?ref[^>]*>/gi, "")
		.replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, "$1")
		.replace(/[[\]{}']{2,}/g, "")
		.trim();
	return (text || site || "a named reference").slice(0, 200);
}

function toLine(event: EvidenceEvent, label: string): Line {
	const source = event.eventType.startsWith("citation_");
	const [before, after] = [event.before, event.after].map((text) =>
		source && text ? sourceName(text) : text,
	);
	const same = source && before === after;
	return {
		label,
		section: event.section,
		parts: same
			? [{ op: "same", text: before }]
			: event.eventType === "sentence_modified"
				? wordDiff(before, after)
				: [
						{ op: "del" as const, text: before },
						{ op: "add" as const, text: before && after ? ` ${after}` : after },
					].filter(({ text }) => text),
	};
}

/** The events by edit, newest first, with edits that changed nothing Refract reads. */
export function byEdit(revisions: Revision[], events: EvidenceEvent[]): Edit[] {
	return revisions
		.slice(1)
		.map((revision, i) => {
			const found = events.filter((e) => e.toRevisionId === revision.revId);
			const counts = new Map<EvidenceEvent["eventType"], number>();
			const lines: Line[] = [];
			for (const event of found) {
				const label = LABELS[event.eventType];
				if (label) lines.push(toLine(event, label));
				else
					counts.set(event.eventType, (counts.get(event.eventType) ?? 0) + 1);
			}
			const also = [...counts].flatMap(([type, n]) => {
				const words = ALSO[type];
				if (!words) return [];
				if (type === "revert_detected") return [words[0]];
				return [`${n} ${n === 1 ? words[0] : words[1]}`];
			});
			return {
				from: revisions[i].revId,
				to: revision.revId,
				timestamp: revision.timestamp,
				lines,
				also,
			};
		})
		.reverse();
}
