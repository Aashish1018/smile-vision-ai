import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import { goTo } from "../scroll";
import { play } from "../sound";
import { SECTIONS, useLanding, viewAt, type ChapterId } from "../store";
import { MouthMenu } from "./MouthMenu";

/** A real link to a chapter: shareable, works with the keyboard, scrolls smoothly when clicked. */
export function ChapterLink({
  id,
  at,
  onGo,
  ...rest
}: { id: ChapterId; at?: number; onGo?: () => void } & Omit<React.ComponentProps<"a">, "id" | "href" | "onClick">) {
  const click = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    window.history.pushState(null, "", id === "top" ? window.location.pathname : `#${id}`);
    onGo?.();
    goTo(id, at);
  };
  return <a href={id === "top" ? "/" : `#${id}`} onClick={click} {...rest} />;
}

export function Nav() {
  const chapter = useLanding((s) => s.chapter);
  const sound = useLanding((s) => s.sound);
  const biting = useLanding((s) => s.biting);
  const set = useLanding((s) => s.set);
  const list = useRef<HTMLUListElement>(null);
  const pill = useRef<HTMLLIElement>(null);

  // The dark pill slides to whichever section is being read.
  const place = () => {
    const active = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const p = pill.current;
    if (!p) return;
    p.style.opacity = active ? "1" : "0";
    if (!active) return;
    p.style.width = `${active.offsetWidth}px`;
    p.style.transform = `translateX(${active.offsetLeft}px)`;
    const box = list.current!;
    const left = active.offsetLeft - (box.clientWidth - active.offsetWidth) / 2;
    if (box.scrollWidth > box.clientWidth) box.scrollTo({ left, behavior: "smooth" });
  };
  useLayoutEffect(place, [chapter]);
  useEffect(() => {
    void document.fonts?.ready.then(place);
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  // Browser back and forward move between sections too.
  useEffect(() => {
    const back = () => goTo((window.location.hash.slice(1) || "top") as ChapterId);
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  return (
    <header className="l-nav" data-away={biting || undefined}>
      <ChapterLink id="top" className="l-brand" aria-label="SmileOS, back to the top">
        SmileOS
      </ChapterLink>
      <nav aria-label="Sections">
        <ul className="l-pills" ref={list}>
          <li className="l-pill-active" ref={pill} aria-hidden="true" />
          {SECTIONS.map((item) => (
            <li key={item.id}>
              <ChapterLink
                id={item.id}
                at={item.id === "views" ? viewAt("clinic") : undefined}
                aria-current={chapter === item.id ? "true" : undefined}
              >
                {item.label}
              </ChapterLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="l-nav-side">
        <button
          type="button"
          className="l-round l-nav-sound"
          aria-pressed={sound}
          aria-label={sound ? "Turn sound off" : "Turn sound on"}
          title={sound ? "Sound on" : "Sound off"}
          onClick={() => {
            set({ sound: !sound });
            if (!sound) play.shine();
          }}
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        <Link to="/app/scan" className="l-btn l-btn-small">
          Try a screening
        </Link>
        <MouthMenu />
      </div>
    </header>
  );
}
