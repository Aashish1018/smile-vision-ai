import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ApiError } from "@/lib/api";
import LandingPage from "@/pages/LandingPage";

// The landing page and the app never load each other's code. What both need lives in src/jaw and src/components.
const AppFrame = lazy(() => import("@/components/shell/AppFrame"));
const MetricsPage = lazy(() => import("@/pages/MetricsPage"));
const NewScanPage = lazy(() => import("@/pages/NewScanPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const ReviewPage = lazy(() => import("@/pages/ReviewPage"));
const ScanDetailPage = lazy(() => import("@/pages/ScanDetailPage"));
const ScansPage = lazy(() => import("@/pages/ScansPage"));
const SharePage = lazy(() => import("@/pages/SharePage"));
const SolutionsPage = lazy(() => import("@/pages/SolutionsPage"));
const TryOnPage = lazy(() => import("@/pages/TryOnPage"));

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
              <Route element={<AppFrame />}>
                <Route path="/app" element={<ScansPage />} />
                <Route path="/app/scan" element={<NewScanPage />} />
                <Route path="/app/scans/:id" element={<ScanDetailPage />} />
                <Route path="/app/try" element={<TryOnPage />} />
                <Route path="/app/solutions" element={<SolutionsPage />} />
                <Route path="/clinic" element={<ReviewPage />} />
                <Route path="/clinic/metrics" element={<MetricsPage />} />
                <Route path="/share/:token" element={<SharePage />} />
                <Route path="*" element={<NotFound />} />
              </Route>
              {/* There's no sign-in any more; old links land in the app. */}
              <Route path="/login" element={<Navigate to="/app" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
