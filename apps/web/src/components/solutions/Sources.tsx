import type { Article } from "@/lib/api";

/** Who an article relies on, with links. */
export function Sources({ of }: { of: Article }) {
  return (
    <p className="text-sm text-muted-foreground">
      Sources:{" "}
      {of.sources.map(({ label, url }, i) => (
        <span key={label}>
          {i > 0 && ", "}
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="underline hover:text-mark">
              {label}
            </a>
          ) : (
            label
          )}
        </span>
      ))}
    </p>
  );
}
