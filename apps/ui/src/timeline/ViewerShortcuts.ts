export interface ViewerShortcutHandlers {
	next: () => void;
	previous: () => void;
	first: () => void;
	last: () => void;
	focusSearch: () => void;
	copyJson: () => void;
	copyPrompt: () => void;
	toggleHelp: () => void;
}

export type ViewerKeyEvent = Pick<
	KeyboardEvent,
	"key" | "target" | "metaKey" | "ctrlKey" | "altKey"
>;

function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}

/** Run the viewer shortcut for a key event. Returns true when it handled the key. */
export function handleViewerKey(
	event: ViewerKeyEvent,
	handlers: ViewerShortcutHandlers,
): boolean {
	if (event.metaKey || event.ctrlKey || event.altKey) return false;
	if (isEditableTarget(event.target)) return false;
	switch (event.key) {
		case "j":
		case "ArrowDown":
			handlers.next();
			return true;
		case "k":
		case "ArrowUp":
			handlers.previous();
			return true;
		case "g":
			handlers.first();
			return true;
		case "G":
			handlers.last();
			return true;
		case "/":
			handlers.focusSearch();
			return true;
		case "c":
			handlers.copyJson();
			return true;
		case "p":
			handlers.copyPrompt();
			return true;
		case "?":
			handlers.toggleHelp();
			return true;
		default:
			return false;
	}
}
