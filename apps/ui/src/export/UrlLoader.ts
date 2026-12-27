import type { EvidenceEvent, ExternalTimelineMarker } from "../types.js";

export interface LoadedRemoteBundle {
	events: EvidenceEvent[];
	markers: ExternalTimelineMarker[];
	sourceUrl?: string;
	manifestHash?: string;
	merkleRoot?: string;
	bundleHash?: string;
	pageTitle?: string;
	bundleFormat?: "evidence" | "verification";
}

/**
 * Resolve an untrusted query-string URL for client-side fetch.
 * Allows only https: URLs and same-origin relative paths (blocks javascript:, data:, http:, etc.).
 */
export function validateSafeBundleUrl(
	raw: string | null,
	baseHref: string,
): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const resolved = new URL(trimmed, baseHref);
		if (resolved.protocol === "https:") return resolved.href;
		const base = new URL(baseHref);
		if (
			resolved.origin === base.origin &&
			(resolved.protocol === "http:" || resolved.protocol === "https:")
		) {
			return resolved.href;
		}
		return null;
	} catch {
		return null;
	}
}

export interface ParsedEventsResult {
	events: EvidenceEvent[];
	manifestHash?: string;
	merkleRoot?: string;
	bundleHash?: string;
	pageTitle?: string;
	bundleFormat?: "evidence" | "verification";
}

/**
 * Parse an exported Refract file in NDJSON/JSONL, JSON array, or either bundle
 * format: `refract-verification-bundle/v1` (`{ events, manifest, proofs }`) or
 * `refract-evidence-bundle/v1` (`{ outputEvents, inputRevisions, bundleHash }`).
 * The two carry different integrity claims, so they stay distinct here.
 */
export function parseEventsPayloadWithMeta(text: string): ParsedEventsResult {
	const trimmed = text.trim();
	if (!trimmed) return { events: [] };

	if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
		try {
			const parsed = JSON.parse(trimmed) as unknown;
			if (Array.isArray(parsed)) {
				return { events: parsed as EvidenceEvent[] };
			}
			if (parsed && typeof parsed === "object") {
				const bundle = parsed as Record<string, unknown>;
				if (bundle.format === "refract-evidence-bundle/v1") {
					if (!Array.isArray(bundle.outputEvents)) {
						throw new Error("Evidence bundle has no outputEvents array");
					}
					return {
						events: bundle.outputEvents as EvidenceEvent[],
						bundleHash:
							typeof bundle.bundleHash === "string"
								? bundle.bundleHash
								: undefined,
						pageTitle:
							typeof bundle.pageTitle === "string"
								? bundle.pageTitle
								: undefined,
						bundleFormat: "evidence",
					};
				}
				if (
					typeof bundle.format === "string" &&
					bundle.format !== "refract-verification-bundle/v1"
				) {
					throw new Error(
						`Unsupported Refract bundle format: ${bundle.format}`,
					);
				}
				if (Array.isArray(bundle.events)) {
					const manifest = bundle.manifest as
						| { manifestHash?: unknown; merkleRoot?: unknown }
						| undefined;
					return {
						events: bundle.events as EvidenceEvent[],
						manifestHash:
							typeof manifest?.manifestHash === "string"
								? manifest.manifestHash
								: undefined,
						merkleRoot:
							typeof manifest?.merkleRoot === "string"
								? manifest.merkleRoot
								: undefined,
						bundleFormat: "verification",
					};
				}
				// Single JSON object line (1-line NDJSON)
				if ("eventType" in bundle) {
					return { events: [bundle as unknown as EvidenceEvent] };
				}
			}
		} catch (err) {
			// Re-throw explicit format errors; malformed JSON falls through to the line parser.
			if (
				err instanceof Error &&
				err.message.startsWith("Unsupported Refract bundle format")
			) {
				throw err;
			}
			if (
				err instanceof Error &&
				err.message === "Evidence bundle has no outputEvents array"
			) {
				throw err;
			}
		}
	}

	const lines = trimmed.split("\n").filter((l) => l.trim().length > 0);
	return { events: lines.map((l) => JSON.parse(l) as EvidenceEvent) };
}

/** Parse an exported Refract file and return only its EvidenceEvent array. */
export function parseEventsPayload(text: string): EvidenceEvent[] {
	return parseEventsPayloadWithMeta(text).events;
}

/** Parse a JSON array of ExternalTimelineMarker records. */
export function parseMarkersPayload(text: string): ExternalTimelineMarker[] {
	const trimmed = text.trim();
	if (!trimmed) return [];
	const parsed = JSON.parse(trimmed) as unknown;
	if (!Array.isArray(parsed)) return [];
	return parsed.filter(
		(m): m is ExternalTimelineMarker =>
			Boolean(m) &&
			typeof m === "object" &&
			typeof (m as ExternalTimelineMarker).timestamp === "string" &&
			typeof (m as ExternalTimelineMarker).label === "string",
	);
}

/**
 * Read `?src=` and optional `?markers=` from a query string and fetch them in the browser.
 * Returns null if no valid `src` parameter is present.
 */
export async function loadFromQueryParams(
	search: string,
	baseHref: string,
	fetcher: typeof fetch = fetch,
): Promise<LoadedRemoteBundle | null> {
	const params = new URLSearchParams(search);
	const srcUrl = validateSafeBundleUrl(params.get("src"), baseHref);
	if (!srcUrl) return null;

	const resp = await fetcher(srcUrl);
	if (!resp.ok) {
		throw new Error(`HTTP ${resp.status} loading ${srcUrl}`);
	}
	const {
		events,
		manifestHash,
		merkleRoot,
		bundleHash,
		pageTitle,
		bundleFormat,
	} = parseEventsPayloadWithMeta(await resp.text());

	let markers: ExternalTimelineMarker[] = [];
	const markersUrl = validateSafeBundleUrl(params.get("markers"), baseHref);
	if (markersUrl) {
		const mResp = await fetcher(markersUrl);
		if (mResp.ok) {
			markers = parseMarkersPayload(await mResp.text());
		}
	}

	return {
		events,
		markers,
		sourceUrl: srcUrl,
		...(manifestHash ? { manifestHash } : {}),
		...(merkleRoot ? { merkleRoot } : {}),
		...(bundleHash ? { bundleHash } : {}),
		...(pageTitle ? { pageTitle } : {}),
		...(bundleFormat ? { bundleFormat } : {}),
	};
}
