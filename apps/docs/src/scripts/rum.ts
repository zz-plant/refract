// Optional, privacy-friendly RUM and error reporting. Active only when
// PUBLIC_RUM_ENDPOINT is set at build time; no cookies, IDs or prompt data.
interface RumPayload {
	type: string;
	name?: string;
	value?: number;
	message?: string;
	source?: string;
	path: string;
	ts: number;
}

type LayoutShiftEntry = PerformanceEntry & {
	value?: number;
	hadRecentInput?: boolean;
};

export function startRum(): void {
	const endpoint = (import.meta.env as Record<string, string | undefined>)
		.PUBLIC_RUM_ENDPOINT;
	if (!endpoint || navigator.doNotTrack === "1") return;

	const send = (payload: Omit<RumPayload, "path" | "ts">) => {
		const body = JSON.stringify({
			...payload,
			path: location.pathname,
			ts: Date.now(),
		} satisfies RumPayload);
		try {
			if (navigator.sendBeacon) {
				navigator.sendBeacon(
					endpoint,
					new Blob([body], { type: "application/json" }),
				);
			} else {
				void fetch(endpoint, {
					method: "POST",
					body,
					keepalive: true,
					headers: { "content-type": "application/json" },
				}).catch(() => {});
			}
		} catch {
			// Reporting must never affect the page.
		}
	};

	window.addEventListener("error", (event) => {
		send({
			type: "error",
			message: String(event.message).slice(0, 200),
			source: (event.filename ?? "").replace(location.origin, "").slice(0, 120),
		});
	});
	window.addEventListener("unhandledrejection", (event) => {
		send({ type: "rejection", message: String(event.reason).slice(0, 200) });
	});

	if (!("PerformanceObserver" in window)) return;
	try {
		const lcp = new PerformanceObserver((list) => {
			const entries = list.getEntries();
			const last = entries[entries.length - 1];
			if (last) {
				send({
					type: "web_vital",
					name: "LCP",
					value: Math.round(last.startTime),
				});
			}
		});
		lcp.observe({ type: "largest-contentful-paint", buffered: true });
	} catch {
		// Unsupported entry type.
	}
	try {
		let cls = 0;
		const shifts = new PerformanceObserver((list) => {
			for (const entry of list.getEntries() as LayoutShiftEntry[]) {
				if (!entry.hadRecentInput && typeof entry.value === "number") {
					cls += entry.value;
				}
			}
		});
		shifts.observe({ type: "layout-shift", buffered: true });
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden" && cls > 0) {
				send({
					type: "web_vital",
					name: "CLS",
					value: Math.round(cls * 1000) / 1000,
				});
			}
		});
	} catch {
		// Unsupported entry type.
	}
}
