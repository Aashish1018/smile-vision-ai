import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ApiError } from "@/lib/api";
import LandingPage from "@/pages/LandingPage";

// The landing page and the app never load each other's code: 3D stays out of the app, and vice versa.
const AppLayout = lazy(() => import("@/components/AppLayout"));
const ClinicPage = lazy(() => import("@/pages/ClinicPage"));
const MetricsPage = lazy(() => import("@/pages/MetricsPage"));
const NewScanPage = lazy(() => import("@/pages/NewScanPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const PatientLayout = lazy(() => import("@/components/shell/PatientLayout"));
const ScanDetailPage = lazy(() => import("@/pages/ScanDetailPage"));
const ScansPage = lazy(() => import("@/pages/ScansPage"));
const SharePage = lazy(() => import("@/pages/SharePage"));
const SolutionsPage = lazy(() => import("@/pages/SolutionsPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/share/:token" element={<SharePage />} />
              <Route element={<PatientLayout />}>
                <Route path="/app" element={<ScansPage />} />
                <Route path="/app/scan" element={<NewScanPage />} />
                <Route path="/app/scans/:id" element={<ScanDetailPage />} />
                <Route path="/app/solutions" element={<SolutionsPage />} />
              </Route>
              <Route element={<AppLayout />}>
                <Route path="/clinic" element={<ClinicPage />} />
                <Route path="/clinic/metrics" element={<MetricsPage />} />
              </Route>
              {/* There's no sign-in any more; old links land in the app. */}
              <Route path="/login" element={<Navigate to="/app" replace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
