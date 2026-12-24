import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Menu, Volume2, VolumeX, X } from "lucide-react";
import { holdPage } from "../scroll";
import { play } from "../sound";
import { SECTIONS, useLanding, viewAt } from "../store";
import { ChapterLink } from "./Nav";
import { TeethRow } from "./TeethRow";

/** The menu on small screens: a mouth bites the page, then opens with the sections inside. */
export function MouthMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const chapter = useLanding((s) => s.chapter);
  const sound = useLanding((s) => s.sound);
  const set = useLanding((s) => s.set);
  const show = () => {
    dialog.current?.showModal();
    holdPage(true);
    setOpen(true);
    play.chomp();
  };
  const close = () => {
    dialog.current?.close();
    holdPage(false); // at once, not when the close event arrives: a link is about to scroll
  };
  return (
    <>
      <button type="button" className="l-round l-menu-button" aria-haspopup="dialog" aria-expanded={open} aria-label="Menu" onClick={show}>
        <Menu size={20} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        className="l-menu"
        aria-label="Menu"
        onClose={() => {
          holdPage(false);
          setOpen(false);
        }}
      >
        <div className="l-menu-jaw" data-jaw="upper">
          <TeethRow jaw="upper" />
        </div>
        <nav aria-label="Sections">
          {SECTIONS.map((item) => (
            <ChapterLink
              key={item.id}
              id={item.id}
              at={item.id === "views" ? viewAt("clinic") : undefined}
              aria-current={chapter === item.id ? "true" : undefined}
              onGo={close}
            >
              {item.label}
            </ChapterLink>
          ))}
          <div className="l-menu-side">
            <Link to="/app/scan" className="l-btn l-btn-cream" onClick={close}>
              Try a screening
            </Link>
            <button
              type="button"
              className="l-round"
              aria-pressed={sound}
              aria-label={sound ? "Turn sound off" : "Turn sound on"}
              onClick={() => {
                set({ sound: !sound });
                if (!sound) play.shine();
              }}
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
            <button type="button" className="l-round" aria-label="Close the menu" onClick={close}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </nav>
        <div className="l-menu-jaw" data-jaw="lower">
          <TeethRow jaw="lower" />
        </div>
      </dialog>
    </>
  );
}
