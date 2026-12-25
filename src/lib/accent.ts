import { useSyncExternalStore } from "react";

// the accent is a per-device setting like the theme. globals.css turns
// data-accent on <html> into colours; these hues are only for the swatches
export const ACCENTS = [
	["purple", 295],
	["pink", 350],
	["orange", 48],
	["green", 155],
	["teal", 195],
	["blue", 255],
] as const;
export type Accent = (typeof ACCENTS)[number][0];

export const ACCENT_KEY = "accent";
const DEFAULT: Accent = "purple";
const listeners = new Set<() => void>();

const read = () =>
	(document.documentElement.dataset.accent as Accent | undefined) ?? DEFAULT;

export function setAccent(accent: Accent) {
	document.documentElement.dataset.accent = accent;
	try {
		localStorage.setItem(ACCENT_KEY, accent);
	} catch {
		// storage can be blocked; the choice then lasts until reload
	}
	for (const listener of listeners) listener();
}

export function useAccent(): Accent {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		read,
		() => DEFAULT,
	);
}
