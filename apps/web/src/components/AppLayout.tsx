import { useEffect } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/AppShell";
import { useTheme } from "@/contexts/ThemeContext";

/** Everything the app screens share. Loaded on demand, so the landing page doesn't pay for it. */
export default function AppLayout() {
  const { theme } = useTheme();
  // Phone browsers paint their own bars in the page's colour.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#22080f" : "#f8c3ba");
  }, [theme]);
  return (
    <TooltipProvider>
      <Toaster position="top-center" />
      <AppShell />
    </TooltipProvider>
  );
}
