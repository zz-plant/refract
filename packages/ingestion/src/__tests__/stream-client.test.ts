import { afterEach, describe, expect, it, vi } from "vitest";
import { type StreamEvent, WikimediaStreamClient } from "../stream-client.js";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

describe("WikimediaStreamClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("filters by multiple titles, wikis, and namespaces (including Talk namespace 1)", async () => {
    const payload = [
      "id: cursor-1\n",
      `data: ${JSON.stringify({ wiki: "enwiki", title: "Pluto", page_id: 1, rev_id: 101, parent_id: 100, timestamp: 1700000001, user: "Alice", comment: "edit", minor: false, type: "edit", namespace: 0, bot: false })}\n\n`,
      "id: cursor-2\n",
      `data: ${JSON.stringify({ wiki: "enwiki", title: "Unrelated", page_id: 2, rev_id: 102, parent_id: 101, timestamp: 1700000002, user: "Bob", comment: "edit", minor: false, type: "edit", namespace: 0, bot: false })}\n\n`,
      "id: cursor-3\n",
      `data: ${JSON.stringify({ wiki: "enwiki", title: "Talk:Pluto", page_id: 3, rev_id: 103, parent_id: 102, timestamp: 1700000003, user: "Carol", comment: "reply", minor: false, type: "edit", namespace: 1, bot: false })}\n\n`,
      "id: cursor-4\n",
      `data: ${JSON.stringify({ wiki: "dewiki", title: "Mars", page_id: 4, rev_id: 104, parent_id: 103, timestamp: 1700000004, user: "Bot", comment: "bot", minor: true, type: "edit", namespace: 0, bot: true })}\n\n`,
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(sseResponse(payload));

    const client = new WikimediaStreamClient({
      streamUrl: "https://example.invalid/stream",
      filter: {
        wikis: ["enwiki", "dewiki"],
        titles: ["Pluto", "Talk:Pluto", "Mars"],
        namespaces: [0, 1],
      },
    });

    const events: StreamEvent[] = [];
    for await (const ev of client.connect()) {
      events.push(ev);
    }

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "Pluto", revId: 101, eventId: "cursor-1" });
    expect(events[1]).toMatchObject({ title: "Talk:Pluto", revId: 103, namespace: 1, eventId: "cursor-3" });
    expect(client.getLastEventId()).toBe("cursor-4");
  });

  it("reconnects with Last-Event-ID and stops cleanly on AbortSignal", async () => {
    const controller = new AbortController();
    const seenHeaders: Array<Record<string, string>> = [];

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      if (seenHeaders.length === 1) {
        return sseResponse([
          "id: evt-10\n",
          `data: ${JSON.stringify({ wiki: "enwiki", title: "Pluto", page_id: 1, rev_id: 201, parent_id: 200, timestamp: 1700000010, user: "A", comment: "", minor: false, type: "edit", namespace: 0, bot: false })}\n\n`,
        ]);
      }
      return sseResponse([
        "id: evt-11\n",
        `data: ${JSON.stringify({ wiki: "enwiki", title: "Pluto", page_id: 1, rev_id: 202, parent_id: 201, timestamp: 1700000020, user: "B", comment: "", minor: false, type: "edit", namespace: 0, bot: false })}\n\n`,
      ]);
    });

    const client = new WikimediaStreamClient({
      streamUrl: "https://example.invalid/stream",
      reconnect: true,
      maxReconnectAttempts: 3,
      reconnectBaseDelayMs: 1,
      signal: controller.signal,
      filter: { wiki: "enwiki", title: "Pluto" },
    });

    const events: StreamEvent[] = [];
    for await (const ev of client.connect()) {
      events.push(ev);
      if (events.length === 2) controller.abort();
    }

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seenHeaders[0]["Last-Event-ID"]).toBeUndefined();
    expect(seenHeaders[1]["Last-Event-ID"]).toBe("evt-10");
    expect(events.map((e) => e.revId)).toEqual([201, 202]);
  });
});
