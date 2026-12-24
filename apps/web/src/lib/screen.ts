/** Phones and upright tablets, where the stage sits above the page and not beside it. The same test as in app.css. */
export const isTall = () => window.matchMedia("(max-aspect-ratio: 9/10)").matches;
