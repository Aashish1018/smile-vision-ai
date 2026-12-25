import type { ReactNode } from "react";

/** **bold** and *italic* only: all that the knowledge articles use. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, i) => {
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

/** A section of a knowledge article: paragraphs, and bullet lists that may follow a line directly. */
export function Prose({ text, className }: { text: string; className?: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  let open = false;
  for (const line of text.trim().split("\n")) {
    const list = line.startsWith("- ");
    const last = blocks[blocks.length - 1];
    if (!line.trim()) open = false;
    else if (open && last.list === list) last.lines.push(line);
    else {
      blocks.push({ list, lines: [line] });
      open = true;
    }
  }
  return (
    <div className={className}>
      {blocks.map(({ list, lines }, i) =>
        list ? (
          <ul key={i}>
            {lines.map((line) => (
              <li key={line}>{inline(line.slice(2))}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(lines.join(" "))}</p>
        ),
      )}
    </div>
  );
}
