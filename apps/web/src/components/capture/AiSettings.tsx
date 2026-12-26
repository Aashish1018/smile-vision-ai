import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AI_NAMES, aiReady, forgetAi, goToAi, saveAiChoice, useAiChoice, type AiChoice, type AiProvider } from "@/lib/ai";
import { api, ApiError, type SeeingModel } from "@/lib/api";
import { START_OLLAMA, yourModels } from "@/lib/yours";
import { formatDate } from "@/lib/labels";
import { canConnect, comesBack, keyFor, returned, signIn } from "@/lib/openrouter";
import "./capture.css";

type Company = Exclude<AiProvider, "local" | "yours">;
const KEYS: Record<Company, { at: string; note: string }> = {
  google: { at: "https://aistudio.google.com/api-keys", note: "With billing switched on, this one can also paint looks on the try-on page. Without it a key is free, and then Google may use what you send to improve its products" },
  openai: { at: "https://platform.openai.com/settings/organization/api-keys", note: "Needs credit in your account there" },
  anthropic: { at: "https://platform.claude.com/keys/api-keys", note: "Needs credit in your account there" },
  openrouter: { at: "https://openrouter.ai/keys", note: "One account for the models of nearly every company" },
};
const OWN_KEY = ["google", "openai", "anthropic"] as const;

const reason = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong, please try again");
const rupees = (inr: number) => (inr < 0.1 ? "under ₹0.10" : `about ₹${inr < 10 ? (Math.round(inr * 10) / 10).toFixed(2) : Math.round(inr)}`);
const price = ({ inr }: SeeingModel) => (inr == null ? "price not known" : inr === 0 ? "free" : rupees(inr));

const modelsAt = ({ provider, key }: Pick<AiChoice, "provider" | "key">) => ({
  queryKey: ["models", provider, key],
  queryFn: () => (provider === "yours" ? yourModels() : api.models({ provider, key })),
  enabled: provider === "local" || provider === "yours" || !!key,
  retry: false,
  staleTime: 600_000,
});

/** What there is to pick from, asked live, and which of them it is right now. */
function useModels(choice: AiChoice) {
  const { data, error, isPending, refetch } = useQuery(modelsAt(choice));
  const models = data?.models ?? [];
  const picked = models.find((m) => m.id === choice.model) ?? models.find((m) => m.id === data?.start_with) ?? models[0];
  return { data, error, isPending, refetch, models, picked };
}

/** Which AI looks at the photo: the one on this computer, one with your own key, or one you pay for as you go. */
export function AiSettings() {
  const choice = useAiChoice();
  const { provider } = choice;
  const own = OWN_KEY.find((p) => p === provider);
  const { data } = useQuery(modelsAt({ provider: "local" }));
  const elsewhere = data?.here === false;
  const none = elsewhere && !data.models.length;
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-3 text-xl font-bold tracking-[-0.025em]">Which AI looks at it?</legend>
      <div className="choices ai-ways">
        {!none && (
          <Way
            name={name}
            title={elsewhere ? "As it comes" : "This computer"}
            says={elsewhere ? "Free, a few times a day for everybody together" : data ? "Free, and the photo stays here" : "Free"}
            checked={provider === "local"}
            onPick={() => goToAi("local")}
          />
        )}
        {elsewhere && (
          <Way name={name} title="Your computer" says="Free, with Ollama running on it" checked={provider === "yours"} onPick={() => goToAi("yours")} />
        )}
        <Way name={name} title="Your own key" says="Google, OpenAI or Anthropic" checked={!!own} onPick={() => goToAi("google")} />
        <Way name={name} title="Pay as you go" says="Nearly any model, by OpenRouter" checked={provider === "openrouter"} onPick={() => goToAi("openrouter")} />
      </div>
      <div className="ai-more">
        {own && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Whose key">
            {OWN_KEY.map((p) => (
              <button key={p} type="button" className="ai-company" aria-pressed={p === own} onClick={() => goToAi(p)}>
                {AI_NAMES[p]}
              </button>
            ))}
          </div>
        )}
        {provider === "local" && none ? (
          <p className="font-semibold">This site has no AI of its own yet, so pick yours. Without one you still get your teeth measured, and the try-on</p>
        ) : (
          <Models key={provider} choice={choice} />
        )}
      </div>
    </fieldset>
  );
}

/** The same, folded away where a photo has been looked at before. */
export function AnotherAi({ className }: { className?: string }) {
  const [back] = useState(() => new URLSearchParams(window.location.search).has("code")); // from connecting OpenRouter
  return (
    <details className={className} open={back}>
      <summary className="cursor-pointer font-bold tracking-[-0.02em]">Let another AI look</summary>
      <div className="mt-5">
        <AiSettings />
      </div>
    </details>
  );
}

function Way({ name, title, says, checked, onPick }: { name: string; title: string; says: string; checked: boolean; onPick: () => void }) {
  return (
    <label className="choice">
      <input type="radio" name={name} checked={checked} onChange={onPick} />
      <strong className="block font-bold tracking-[-0.02em]">{title}</strong>
      <span className="text-sm opacity-80">{says}</span>
    </label>
  );
}

function Models({ choice }: { choice: AiChoice }) {
  const { provider, key } = choice;
  const local = provider === "local" || provider === "yours";
  const { data, error, isPending, refetch, models, picked } = useModels(choice);
  const pick = (model: SeeingModel, think = choice.think) => saveAiChoice({ ...choice, model: model.id, think: think && model.thinks });

  // What it says here is what gets used, also before anybody has picked, or when the last pick is gone.
  useEffect(() => {
    if (picked && picked.id !== choice.model && (choice.model || data?.start_with))
      saveAiChoice({ ...choice, model: picked.id, think: choice.think && picked.thinks });
  }, [picked, choice, data]);

  const refused = error instanceof ApiError && error.code === "ai_key";
  if (!local && (!key || refused)) return <Key provider={provider} refused={refused ? reason(error) : undefined} />;
  return (
    <>
      {!local && (
        <p>
          <strong className="font-bold">Your key for {AI_NAMES[provider]} is in</strong>
          <button type="button" className="ai-link" onClick={() => forgetAi(provider)}>
            Forget it
          </button>
          {provider === "openrouter" && (
            <a className="ai-link" href="https://openrouter.ai/credits" target="_blank" rel="noreferrer">
              Add credit
            </a>
          )}
        </p>
      )}
      {error ? (
        provider === "yours" ? (
          <NoOllama onRetry={refetch} />
        ) : (
          <p role="alert" className="font-semibold">
            {reason(error)}
          </p>
        )
      ) : isPending ? (
        <p className="text-muted-foreground">{local ? "Asking which models are here" : `Asking ${AI_NAMES[provider]} for its models`}</p>
      ) : !picked ? (
        <p role="alert" className="font-semibold">
          {local
            ? "No model on this computer can see pictures yet. With Ollama you get one like this: ollama pull qwen3-vl:4b-instruct"
            : "This key has no model that can look at a photo"}
        </p>
      ) : (
        <>
          <label className="pick">
            Model
            <select value={picked.id} onChange={(e) => pick(models.find((m) => m.id === e.target.value)!)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {data?.here ? m.name : `${m.name}, ${price(m)}`}
                </option>
              ))}
            </select>
          </label>
          {data?.prices_from && (
            <p className="max-w-[56ch] text-sm text-muted-foreground">
              {picked.inr == null
                ? "We don't know what this one costs, so look it up before you use it"
                : picked.inr > 0
                  ? `A photo costs ${rupees(picked.inr)} before tax, going by the prices of ${formatDate(data.prices_from)}`
                  : "This one costs nothing"}
            </p>
          )}
          {picked.thinks && (
            <label className="flex w-fit cursor-pointer items-start gap-3">
              <Checkbox checked={choice.think} onCheckedChange={(on) => pick(picked, on === true)} className="mt-1 size-5" />
              <span>
                Let it think first
                <span className="block text-sm text-muted-foreground">
                  Takes longer and may notice more{picked.inr_thinking ? `, for ${rupees(picked.inr_thinking)} a photo` : ""}
                </span>
              </span>
            </label>
          )}
        </>
      )}
      {(!local || data) && <Where provider={provider} here={!!data?.here} />}
    </>
  );
}

/** The page can't tell whether Ollama is off or only doesn't know this site, so it says how to start it for both. */
function NoOllama({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="grid max-w-[60ch] gap-3">
      <p className="font-semibold">We can't reach Ollama on this computer</p>
      <p className="text-sm text-muted-foreground">
        Quit it if it's running, then start it like this, so that it answers this page. Your browser may also ask whether this site may reach your
        computer
      </p>
      <code className="select-all break-all rounded-2xl bg-muted px-4 py-3 text-sm">{START_OLLAMA}</code>
      <Button variant="secondary" className="w-fit" onClick={() => onRetry()}>
        Try again
      </Button>
    </div>
  );
}

function Where({ provider, here }: { provider: AiProvider; here: boolean }) {
  return (
    <p className="max-w-[56ch] text-sm text-muted-foreground">
      {provider === "yours"
        ? "The AI runs on your computer. Our server prepares each question and checks the answer, and no company gets your photo"
        : provider !== "local"
        ? `${AI_NAMES[provider]} gets your photo, the notes for your plan and what you ask in the chat${
            provider === "openrouter" ? ", and passes them on to whoever runs the model" : ""
          }. The key stays in this browser, and our server only passes it on`
        : here
          ? "Your photo stays on the computer that this app runs on"
          : "Your photo goes to the company that this app was set up with"}
    </p>
  );
}

/** A key goes in here, and is only kept if the company knows it. */
function Key({ provider, refused }: { provider: Company; refused?: string }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [copying, setCopying] = useState(false); // OpenRouter is showing a code in another tab
  const connects = provider === "openrouter" && canConnect();
  const name = AI_NAMES[provider];
  const problem = failed ?? refused;

  const check = useCallback(
    async (text: string) => {
      setBusy(true);
      setFailed(undefined);
      try {
        // What OpenRouter shows to copy is a code. Its keys all start the same way.
        const key = connects && !text.startsWith("sk-or-") ? await keyFor(text) : text;
        const found = await api.models({ provider, key });
        qc.setQueryData(modelsAt({ provider, key }).queryKey, found);
        saveAiChoice({ provider, key, model: found.start_with ?? "", think: false });
      } catch (e) {
        setFailed(reason(e));
      }
      setBusy(false);
    },
    [provider, connects, qc],
  );
  useEffect(() => {
    const code = provider === "openrouter" && returned();
    if (code) void check(code);
  }, [provider, check]);

  const connect = async () => {
    // A tab that opens later than the click gets blocked, so it opens empty and then learns where to go.
    const tab = comesBack() ? null : window.open("", "_blank");
    const url = await signIn();
    if (!tab) return window.location.assign(url);
    tab.opener = null;
    tab.location.href = url;
    setCopying(true);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim()) void check(typed.trim());
  };
  return (
    <>
      {connects && !copying && (
        <div>
          <Button onClick={connect} disabled={busy}>
            {busy ? "Connecting" : "Connect OpenRouter"}
          </Button>
          <p className="mt-3 max-w-[56ch] text-sm text-muted-foreground">
            You sign in there, buy credit and set a limit, and only this browser gets a key. Do it before you pick a photo, because this page opens
            anew. Some models cost nothing
          </p>
        </div>
      )}
      <form onSubmit={submit}>
        <label className="mb-2 block text-sm font-semibold" htmlFor="ai-key">
          {copying ? "The code that OpenRouter shows you" : connects ? "Or paste a key" : `Your ${name} key`}
        </label>
        <div className="ask">
          <input
            id="ai-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Paste it here"
            aria-describedby={problem ? "ai-problem" : undefined}
          />
          <Button type="submit" disabled={!typed.trim() || busy}>
            {busy ? "Checking" : "Check"}
          </Button>
        </div>
      </form>
      {problem && (
        <p id="ai-problem" role="alert" className="font-semibold">
          {problem}
        </p>
      )}
      <p className="max-w-[56ch] text-sm text-muted-foreground">
        <a href={KEYS[provider].at} target="_blank" rel="noreferrer" className="font-semibold text-mark underline underline-offset-4">
          Get a key from {name}
        </a>
        <span className="mt-1 block">{KEYS[provider].note}</span>
      </p>
      <Where provider={provider} here={false} />
    </>
  );
}

/** Next to the button that sends a photo off: where it goes and for how much, or what's still missing. */
export function WhereTo() {
  const choice = useAiChoice();
  const { provider, think } = choice;
  const { picked } = useModels(choice);
  if (provider === "local") return null;
  const inr = think ? picked?.inr_thinking : picked?.inr;
  return (
    <span className="mt-1 block font-semibold text-foreground">
      {provider === "yours" && aiReady(choice)
        ? "Then the AI on your computer looks at it, so keep this page open"
        : aiReady(choice)
        ? `Your photo then goes to ${AI_NAMES[provider]}${inr ? `, for ${rupees(inr)}` : ""}`
        : "First pick an AI that's ready"}
    </span>
  );
}
