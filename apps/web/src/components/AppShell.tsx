import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Gauge, LayoutGrid, Moon, ScanFace, Sun } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTheme } from "@/contexts/ThemeContext";
import { api } from "@/lib/api";
import { chooseClinic, chosenClinic, sideOf } from "@/lib/session";
import { cn } from "@/lib/utils";

export function Brand({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn("flex items-center gap-2.5 text-xl font-extrabold tracking-[-0.045em] text-ivory", className)}>
      <img src="/favicon.svg" alt="" className="size-8" />
      SmileOS
    </Link>
  );
}

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      onClick={toggleTheme}
      className="size-9 rounded-full dv-panel-soft flex items-center justify-center dv-hover"
      aria-label="Toggle theme"
    >
      {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

const NAV = {
  patient: [
    { to: "/app", label: "My scans", icon: LayoutGrid, end: true },
    { to: "/app/scan", label: "New scan", icon: ScanFace, end: false },
  ],
  dentist: [
    { to: "/clinic", label: "Review queue", icon: ClipboardCheck, end: true },
    { to: "/clinic/metrics", label: "AI metrics", icon: Gauge, end: false },
  ],
};

/** Both sides are open to everyone, so you can walk through a scan as the patient and as the dentist. */
function SideSwitch() {
  const side = sideOf(useLocation().pathname);
  return (
    <div className="dv-panel-soft rounded-full p-1 flex text-xs font-semibold" role="group" aria-label="View as">
      {(["patient", "dentist"] as const).map((s) => (
        <Link
          key={s}
          to={s === "patient" ? "/app" : "/clinic"}
          aria-current={side === s ? "true" : undefined}
          className={cn(
            "rounded-full px-3 py-1.5 capitalize transition-colors",
            side === s ? "bg-primary text-primary-foreground" : "dv-muted hover:text-ivory",
          )}
        >
          {s}
        </Link>
      ))}
    </div>
  );
}

function ClinicSelect() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["clinics"], queryFn: api.clinics });
  if (!data?.length) return null;
  const saved = chosenClinic();
  const current = data.find((c) => c.slug === saved)?.slug ?? data[0].slug;
  return (
    <Select
      defaultValue={current}
      onValueChange={(slug) => {
        chooseClinic(slug);
        void qc.invalidateQueries({ queryKey: ["reviews"] });
        void qc.invalidateQueries({ queryKey: ["metrics"] });
      }}
    >
      <SelectTrigger aria-label="Your clinic" className="hidden md:flex h-9 w-48 rounded-full text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {data.map((c) => (
          <SelectItem key={c.slug} value={c.slug}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AppShell() {
  const side = sideOf(useLocation().pathname);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 dv-topbar border-b border-border/60">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3 sm:gap-6">
          <Brand className="max-sm:[&]:text-[0px] max-sm:gap-0" />
          <nav className="flex items-center gap-1" aria-label={side === "dentist" ? "Clinic" : "Patient"}>
            {NAV[side].map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                aria-label={label}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                    isActive ? "bg-card text-card-foreground" : "dv-muted hover:text-ivory",
                  )
                }
              >
                <Icon size={15} />
                <span className="hidden sm:inline">{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {side === "dentist" && <ClinicSelect />}
            <SideSwitch />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
