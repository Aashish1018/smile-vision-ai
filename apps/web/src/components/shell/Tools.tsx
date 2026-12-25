import { Link, useLocation } from "react-router-dom";
import { Moon, Sun, Volume2, VolumeX } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { play, useSound } from "@/jaw/sound";
import { sideOf } from "@/lib/session";

/** Both sides are open to everyone, so you can walk through a scan as the patient and as the dentist. */
export function SideSwitch() {
  const side = sideOf(useLocation().pathname);
  return (
    <div className="app-switch" role="group" aria-label="View as">
      {(["patient", "dentist"] as const).map((s) => (
        <Link key={s} to={s === "patient" ? "/app" : "/clinic"} aria-current={side === s ? "true" : undefined}>
          {s}
        </Link>
      ))}
    </div>
  );
}

export function ThemeToggle({ className = "app-round" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme} className={className} aria-label={theme === "dark" ? "Use the light look" : "Use the dark look"}>
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

/** Off until someone wants it. With sound on, the teeth are piano keys. */
export function SoundToggle() {
  const on = useSound((s) => s.on);
  return (
    <button
      type="button"
      className="app-round"
      aria-pressed={on}
      aria-label={on ? "Turn sound off" : "Turn sound on"}
      title={on ? "Sound on" : "Sound off"}
      onClick={() => {
        useSound.setState({ on: !on });
        play.shine();
      }}
    >
      {on ? <Volume2 size={17} /> : <VolumeX size={17} />}
    </button>
  );
}
