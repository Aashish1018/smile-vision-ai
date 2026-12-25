/**
 * The online version has no server and no AI. It works with three people that we made up on a computer (scripts/people),
 * and with what the real server said about their teeth (services/api/examples/record.py). See `EXAMPLE` in lib/api.ts.
 */
import questions from "./questions.json";

const photos = import.meta.glob<string>("./photos/*.webp", { eager: true, query: "?url", import: "default" });
/** Where somebody's photo is, or the whitened one: `coffee`, `coffee-brighter`. */
export const photoOf = (name: string): string | undefined => photos[`./photos/${name}.webp`];

/** Whose smile you can borrow. */
export const MOUTHS = [
  { name: "coffee", title: "Coffee and a chip" },
  { name: "gap", title: "A gap and a crowd" },
  { name: "urgent", title: "Dentist first" },
];

/** What can be asked, each with the passage of our library that answers it. With a server these are only suggestions. */
export const QUESTIONS = questions;
