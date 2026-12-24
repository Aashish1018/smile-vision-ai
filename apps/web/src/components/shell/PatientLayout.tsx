import { Suspense, useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { LayoutGrid, ScanFace } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { useTheme } from "@/contexts/ThemeContext";
import { Stage } from "@/stage/Stage";
import { actOf, useStage } from "@/stage/store";
import { SideSwitch, SoundToggle, ThemeToggle } from "./Tools";
import "@/app.css";

const LINKS = [
  { to: "/app", label: "My scans", icon: LayoutGrid, at: /^\/app(\/scans\/.*)?$/ },
  { to: "/app/scan", label: "New scan", icon: ScanFace, at: /^\/app\/scan$/ },
];

function Links() {
  const { pathname } = useLocation();
  return LINKS.map(({ to, label, icon: Icon, at }) => (
    <Link key={to} to={to} aria-current={at.test(pathname) ? "page" : undefined}>
      <Icon aria-hidden="true" />
      {label}
    </Link>
  ));
}

/** The patient's screens. The stage outlives page changes, so the jaw carries on from one page to the next. */
export default function PatientLayout() {
  const { theme } = useTheme();
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);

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
      <Toaster position="top-center" />
      <Stage>
        <header className="app-top">
          <Link to="/" className="app-brand" aria-label="SmileOS, home">
            <img src="/favicon.svg" alt="" />
            <span>SmileOS</span>
          </Link>
          <nav className="app-links" aria-label="Patient">
            <Links />
          </nav>
        </header>
        <div className="app-tools">
          <SideSwitch />
          <SoundToggle />
          <ThemeToggle />
        </div>
      </Stage>
      <main className="sheet">
        {/* A new page slides in; the stage beside it doesn't. */}
        <div className="sheet-page" key={pathname}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <nav className="app-tabs" aria-label="Patient">
        <Links />
      </nav>
    </div>
  );
}
