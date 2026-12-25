export type Answer = "approve" | "reject";

const WORDS: Record<Answer, string> = { approve: "Approved", reject: "Sent back" };

/** A rubber stamp. It hovers while you hold the key, and lands when you mean it. */
export function Stamp({ answer, down, by }: { answer: Answer; down: boolean; by: string }) {
  return (
    <div className="stamp-over" aria-hidden="true">
      {/* Real ink never covers evenly. */}
      <svg width="0" height="0" className="absolute">
        <filter id="ink">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 5.6" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
      </svg>
      <div className="stamp" data-answer={answer} data-down={down || undefined}>
        {WORDS[answer]}
        <small>{by}</small>
      </div>
    </div>
  );
}
