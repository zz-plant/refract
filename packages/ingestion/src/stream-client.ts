import type { Revision } from "@refract-org/evidence-graph";
import { defaultUserAgent } from "./wikimedia.js";

const DEFAULT_STREAM_URL = "https://stream.wikimedia.org/v2/stream/recentchange";

export interface StreamEvent {
  wiki: string;
  title: string;
  pageId: number;
  revId: number;
  parentId: number;
  timestamp: number; // Unix epoch seconds
  user: string;
  comment: string;
  minor: boolean;
  type: "edit" | "new";
  /** MediaWiki namespace ID (0 = main article, 1 = Talk, etc.). */
  namespace?: number;
  /** SSE `id:` cursor for resuming with `Last-Event-ID`. */
  eventId?: string;
}

export interface StreamClientOptions {
  streamUrl?: string;
  /** Sent as is. Without it, the one set with setDefaultUserAgent, or DEFAULT_USER_AGENT. */
  userAgent?: string;
  /** Resume from a previous SSE `id:` via the `Last-Event-ID` request header. */
  lastEventId?: string;
  /** Automatically reconnect on transient disconnects using `Last-Event-ID`. Default `false`. */
  reconnect?: boolean;
  /** Maximum consecutive reconnect attempts when `reconnect` is `true`. Default `5`. */
  maxReconnectAttempts?: number;
  /** Base delay in ms for exponential reconnect backoff. Default `500`. */
  reconnectBaseDelayMs?: number;
  /** Optional abort signal to stop streaming cleanly. */
  signal?: AbortSignal;
  filter?: {
    wiki?: string; // e.g., "enwiki"
    wikis?: readonly string[];
    title?: string; // exact page title match
    titles?: readonly string[];
    /** Allowed MediaWiki namespaces. Default `[0]` (mainspace only); pass `[0, 1]` to include Talk pages. */
    namespaces?: readonly number[];
    /** Include bot edits when `true`. Default `false`. */
    includeBots?: boolean;
  };
}

/**
 * Reads Wikimedia's recent-changes event stream (server-sent events) and yields matching
 * edits with optional multi-page, multi-wiki, and namespace filtering, `Last-Event-ID`
 * tracking, and automatic reconnect backoff.
 */
export class WikimediaStreamClient {
  private streamUrl: string;
  private filter?: StreamClientOptions["filter"];
  private userAgent: string;
  private lastEventId?: string;
  private reconnect: boolean;
  private maxReconnectAttempts: number;
  private reconnectBaseDelayMs: number;
  private signal?: AbortSignal;

  constructor(opts: StreamClientOptions = {}) {
    this.streamUrl = opts.streamUrl ?? DEFAULT_STREAM_URL;
    this.userAgent = opts.userAgent ?? defaultUserAgent();
    this.filter = opts.filter;
    this.lastEventId = opts.lastEventId;
    this.reconnect = opts.reconnect ?? false;
    this.maxReconnectAttempts = opts.maxReconnectAttempts ?? 5;
    this.reconnectBaseDelayMs = opts.reconnectBaseDelayMs ?? 500;
    this.signal = opts.signal;
  }

  /** The most recent SSE `id:` seen on the stream, for resuming with `Last-Event-ID`. */
  getLastEventId(): string | undefined {
    return this.lastEventId;
  }

  async *connect(): AsyncGenerator<StreamEvent> {
    const wikiSet = this.filter?.wikis ? new Set(this.filter.wikis) : undefined;
    const titleSet = this.filter?.titles ? new Set(this.filter.titles) : undefined;
    const namespaceSet = new Set(this.filter?.namespaces ?? [0]);
    const includeBots = this.filter?.includeBots ?? false;

    let attempts = 0;

    while (!this.signal?.aborted) {
      const headers: Record<string, string> = {
        Accept: "text/event-stream",
        "User-Agent": this.userAgent,
      };
      if (this.lastEventId) {
        headers["Last-Event-ID"] = this.lastEventId;
      }

      let response: Response;
      try {
        response = await fetch(this.streamUrl, { headers, signal: this.signal });
      } catch (err) {
        if (this.signal?.aborted) return;
        if (!this.reconnect || attempts >= this.maxReconnectAttempts) throw err;
        attempts++;
        await sleepMs(this.reconnectBaseDelayMs * 2 ** (attempts - 1), this.signal);
        continue;
      }

      if (!response.ok || !response.body) {
        const err = new Error(`Failed to connect to stream: ${response.status}`);
        if (!this.reconnect || attempts >= this.maxReconnectAttempts) throw err;
        attempts++;
        await sleepMs(this.reconnectBaseDelayMs * 2 ** (attempts - 1), this.signal);
        continue;
      }

      attempts = 0;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let pendingEventId: string | undefined;

      try {
        while (!this.signal?.aborted) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const rawLine of lines) {
            const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
            if (line.startsWith("id: ")) {
              pendingEventId = line.slice(4).trim();
              this.lastEventId = pendingEventId;
              continue;
            }
            if (!line.startsWith("data: ")) continue;

            const data = line.slice(6);
            try {
              const event = JSON.parse(data) as {
                wiki?: string;
                title?: string;
                page_id?: number;
                rev_id?: number;
                parent_id?: number;
                timestamp?: number;
                user?: string;
                comment?: string;
                minor?: boolean;
                type?: string;
                namespace?: number;
                bot?: boolean;
              };

              if (!event.wiki) continue;
              if (!includeBots && event.bot) continue;
              const ns = event.namespace ?? 0;
              if (!namespaceSet.has(ns)) continue;
              if (this.filter?.wiki && event.wiki !== this.filter.wiki) continue;
              if (wikiSet && !wikiSet.has(event.wiki)) continue;
              const title = event.title ?? "";
              if (this.filter?.title && title !== this.filter.title) continue;
              if (titleSet && !titleSet.has(title)) continue;

              yield {
                wiki: event.wiki,
                title,
                pageId: event.page_id ?? 0,
                revId: event.rev_id ?? 0,
                parentId: event.parent_id ?? 0,
                timestamp: event.timestamp ?? 0,
                user: event.user ?? "",
                comment: event.comment ?? "",
                minor: event.minor ?? false,
                type: (event.type === "new" ? "new" : "edit") as "edit" | "new",
                ...(ns !== 0 ? { namespace: ns } : {}),
                ...(pendingEventId ? { eventId: pendingEventId } : {}),
              };
            } catch (err) {
              console.error("refract: stream-client: failed to parse event", err);
            }
          }
        }
      } catch (err) {
        if (this.signal?.aborted) return;
        if (!this.reconnect || attempts >= this.maxReconnectAttempts) throw err;
      } finally {
        reader.releaseLock();
      }

      if (!this.reconnect || this.signal?.aborted) return;
      attempts++;
      if (attempts > this.maxReconnectAttempts) return;
      await sleepMs(this.reconnectBaseDelayMs * 2 ** (attempts - 1), this.signal);
    }
  }

  static toRevision(event: StreamEvent): Revision {
    return {
      revId: event.revId,
      ...(event.parentId > 0 ? { parentId: event.parentId } : {}),
      pageId: event.pageId,
      pageTitle: event.title,
      timestamp: new Date(event.timestamp * 1000).toISOString(),
      user: event.user,
      comment: event.comment,
      content: "", // content not available in stream — fetch separately
      size: 0,
      minor: event.minor,
    };
  }
}

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
