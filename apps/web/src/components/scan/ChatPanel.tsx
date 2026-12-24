import { useRef, useState, type FormEvent } from "react";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, streamPost, type ChatTurn } from "@/lib/api";
import { live, scene } from "@/stage/store";

interface Citation {
  n: number;
  title: string;
  heading: string;
  url: string | null;
}

interface Message extends ChatTurn {
  citations?: Citation[];
  error?: boolean;
}

const SUGGESTIONS = ["How long does whitening last?", "Is bonding reversible?", "What should I ask my dentist?"];

export function ChatPanel({ scanId }: { scanId?: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    abort.current = new AbortController();

    const patchLast = (fn: (m: Message) => Message) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);

    try {
      await streamPost(
        "/api/chat",
        { question, history, scan_id: scanId ?? null },
        (event, data) => {
          if (event === "citations") patchLast((m) => ({ ...m, citations: data as Citation[] }));
          else if (event === "token") {
            patchLast((m) => ({ ...m, content: m.content + (data as string) }));
            live.talk = 1; // the jaw says it
            scene.redraw();
          }
          else if (event === "replace") patchLast((m) => ({ ...m, content: data as string }));
        },
        abort.current.signal,
      );
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
      patchLast((m) => ({ ...m, content: message, error: true }));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  return (
    <div className="space-y-5">
      {messages.length === 0 ? (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => void ask(s)} className="rounded-full bg-secondary px-4 py-2.5 font-semibold tracking-[-0.01em] transition-colors hover:bg-primary hover:text-primary-foreground">
              {s}
            </button>
          ))}
        </div>
      ) : (
        <ol className="space-y-5" aria-live="polite">
          {messages.map((m, i) => (
            <li key={i} className={m.role === "user" ? "flex justify-end" : ""}>
              {m.role === "user" ? (
                <p className="max-w-[85%] rounded-[1.6rem] rounded-br-md bg-primary px-5 py-3 text-primary-foreground">{m.content}</p>
              ) : (
                <Answer message={m} />
              )}
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={onSubmit} className="ask">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask in your own words"
          maxLength={1000}
          aria-label="Your question"
        />
        <Button type="submit" size="icon" disabled={busy || input.trim().length < 2} aria-label="Send">
          <ArrowUp />
        </Button>
      </form>
    </div>
  );
}

function Answer({ message: m }: { message: Message }) {
  if (!m.content) return <p className="dots" role="status" aria-label="Looking it up" />;
  const cited = m.error ? [] : (m.citations ?? []).filter((c) => m.content.includes(`[${c.n}]`));
  return (
    <div className={m.error ? "font-semibold text-destructive" : ""}>
      <p className="max-w-[60ch] whitespace-pre-wrap text-lg leading-relaxed">{m.content}</p>
      {cited.length > 0 && (
        <ul className="mt-2 text-sm text-muted-foreground">
          {cited.map((c) => (
            <li key={c.n}>
              [{c.n}]{" "}
              {c.url ? (
                <a href={c.url} target="_blank" rel="noreferrer" className="underline hover:text-mark">
                  {c.title} › {c.heading}
                </a>
              ) : (
                `${c.title} › ${c.heading}`
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
