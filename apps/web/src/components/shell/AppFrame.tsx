import { Suspense, useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ClipboardCheck, Gauge, LayoutGrid, ScanFace, Smile, WandSparkles } from "lucide-react";
import { Brand } from "@/components/Brand";
import { Toaster } from "@/components/ui/sonner";
import { useTheme } from "@/contexts/ThemeContext";
import { EXAMPLE } from "@/lib/api";
import { sideOf } from "@/lib/session";
import { Stage } from "@/stage/Stage";
import { actOf, useStage } from "@/stage/store";
import { SideSwitch, SoundToggle, ThemeToggle } from "./Tools";
import "@/app.css";

const MENU = {
  patient: [
    { to: "/app", label: "My scans", icon: LayoutGrid, at: /^\/app(\/scans\/.*)?$/ },
    { to: "/app/scan", label: "New scan", icon: ScanFace, at: /^\/app\/scan$/ },
    { to: "/app/try", label: "Try it on", icon: WandSparkles, at: /^\/app\/try$/ },
    { to: "/app/solutions", label: "Solutions", icon: Smile, at: /^\/app\/solutions$/ },
  ],
  dentist: [
    { to: "/clinic", label: "Review queue", icon: ClipboardCheck, at: /^\/clinic$/ },
    { to: "/clinic/metrics", label: "AI metrics", icon: Gauge, at: /^\/clinic\/metrics$/ },
  ],
};

function Menu({ className }: { className: string }) {
  const { pathname } = useLocation();
  const side = sideOf(pathname);
  return (
    <nav className={className} aria-label={side === "dentist" ? "Clinic" : "Patient"}>
      {MENU[side].map(({ to, label, icon: Icon, at }) => (
        <Link key={to} to={to} aria-current={at.test(pathname) ? "page" : undefined}>
          <Icon aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Every screen of the app, on both sides, and shared links. The stage outlives page changes, so the jaw carries on from one to the next. */
export default function AppFrame() {
  const { theme } = useTheme();
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  // Somebody who was sent a link has no scans to look through yet.
  const guest = pathname.startsWith("/share/");

  // The frame's colours and, on phones, the stage's height follow what the jaw is doing.
  useEffect(() => {
    const el = root.current!;
    const show = (stage: ReturnType<typeof useStage.getState>) => {
      el.dataset.act = actOf(stage);
      el.toggleAttribute("data-serious", stage.serious);
    };
    show(useStage.getState());
    return useStage.subscribe(show);
  }, []);

  // Phone browsers paint their own bars in the page's colour.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#3a0f19" : "#f4a49f");
  }, [theme]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="app" ref={root}>
      <Toaster />
      <Stage>
        <header className="app-top">
          <Brand />
          {guest ? (
            <nav className="app-links">
              <Link to="/app/scan">Try it yourself</Link>
            </nav>
          ) : (
            <Menu className="app-links" />
          )}
        </header>
        <div className="app-tools">
          {!guest && <SideSwitch />}
          <SoundToggle />
          <ThemeToggle />
        </div>
      </Stage>
      <main className="sheet">
        {EXAMPLE && pathname !== "/app/try" && <p className="made-up">No server is connected here yet, so scans are off. The try-on works</p>}
        {/* A new page slides in; the stage beside it doesn't. */}
        <div className="sheet-page" key={pathname}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      {!guest && <Menu className="app-tabs" />}
    </div>
  );
}
