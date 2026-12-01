// The engine's captured Pluto events (CORE_ASSETS in site.mjs), served from
// the docs/examples copy so the hosted viewer can open them from the home page.
import ndjson from "../../../../docs/examples/pluto-events.ndjson?raw";

export function GET() {
	return new Response(ndjson, {
		headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
	});
}
