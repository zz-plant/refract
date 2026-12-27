// Optional RUM/error collector for the docs site. Accepts small JSON beacons
// from the production origin or a preview deployment and writes them to
// Workers Logs (or Logpush); it stores nothing and sets no cookies.
const ALLOWED_ORIGINS = [
	/^https:\/\/zz-plant\.github\.io$/,
	/^https:\/\/[a-z0-9-]+\.refract-docs\.pages\.dev$/,
];

export default {
	async fetch(request: Request): Promise<Response> {
		const origin = request.headers.get("Origin") ?? "";
		const allowed = ALLOWED_ORIGINS.some((pattern) => pattern.test(origin));
		const headers: Record<string, string> = allowed
			? {
					"Access-Control-Allow-Origin": origin,
					"Access-Control-Allow-Methods": "POST, OPTIONS",
					"Access-Control-Allow-Headers": "content-type",
					Vary: "Origin",
				}
			: { Vary: "Origin" };
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers });
		}
		if (request.method !== "POST") {
			return new Response("method not allowed", { status: 405, headers });
		}
		if (!allowed) {
			return new Response("origin not allowed", { status: 403, headers });
		}
		const text = await request.text();
		if (text.length > 4096) {
			return new Response("payload too large", { status: 413, headers });
		}
		let data: Record<string, unknown>;
		try {
			const parsed = JSON.parse(text) as unknown;
			if (!parsed || typeof parsed !== "object") throw new Error("not an object");
			data = parsed as Record<string, unknown>;
		} catch {
			return new Response("bad json", { status: 400, headers });
		}
		const event = {
			kind: "rum",
			type: typeof data.type === "string" ? data.type.slice(0, 32) : "unknown",
			name: typeof data.name === "string" ? data.name.slice(0, 32) : undefined,
			value: typeof data.value === "number" ? data.value : undefined,
			message:
				typeof data.message === "string" ? data.message.slice(0, 200) : undefined,
			source:
				typeof data.source === "string" ? data.source.slice(0, 120) : undefined,
			path: typeof data.path === "string" ? data.path.slice(0, 200) : undefined,
			ts: typeof data.ts === "number" ? data.ts : Date.now(),
		};
		console.log(JSON.stringify(event));
		return new Response(null, { status: 204, headers });
	},
};
