import type { JawModel } from "../jaw/JawModel";

// The page's text reads this file too, so nothing here may import three.js: it would delay the first paint.

/** The model, for page elements that point at a tooth. Null until the scene has loaded. */
export const jaw: { model: JawModel | null; time: number } = { model: null, time: 0 };

/** Eased 0..1 weights of the views that change the scene, shared between the actors on stage. */
export const looks = { clinic: 0, engineer: 0 };

/** The treatment cards on the page. A hologram floats above each, wherever it is. */
export const platforms: (HTMLElement | null)[] = [null, null, null];
/** The heading above them, which the holograms stay clear of. */
export const ceiling: { el: HTMLElement | null } = { el: null };

/** How big the parked <Bubble /> should be: 0 none, 1 a full bubble, POP bursts it. */
export const bubblegum = { size: 0 };
