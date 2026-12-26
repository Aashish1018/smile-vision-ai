/**
 * Whose smile you can borrow on the try-on page, and what our library can be asked. The people don't exist: a picture model made
 * them (see photos/README.md). `points.json` has the outlines of their teeth, found by the same finder as anybody's.
 */
import questions from "./questions.json";

const photos = import.meta.glob<string>("./photos/*.webp", { eager: true, query: "?url", import: "default" });
export const photoOf = (name: string): string | undefined => photos[`./photos/${name}.webp`];

export const SMILES = [
  { name: "crowded", title: "Crooked front teeth" },
  { name: "coffee", title: "Coffee stains" },
  { name: "gap", title: "A gap in front" },
];

/** What can be asked, each with the passage of our library that answers it. With a server these are only suggestions. */
export const QUESTIONS = questions;
