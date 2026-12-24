import { PlugZap, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";

/** What a page shows when its data didn't arrive, so a stopped API never looks like an empty list. */
export function PageError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const offline = error instanceof ApiError && error.code === "unreachable";
  return (
    <div className="dv-panel rounded-3xl p-12 text-center" role="alert">
      <PlugZap className="mx-auto text-mark mb-3" />
      <p className="font-semibold">{offline ? "The SmileOS API isn't running" : "This didn't load"}</p>
      <p className="dv-muted text-sm mt-1 max-w-md mx-auto">
        {offline ? (
          <>
            This page needs it for real scans and plans. Start it with <code>docker compose up</code>, then try again.
          </>
        ) : error instanceof ApiError ? (
          error.message
        ) : (
          "Something went wrong. Please try again."
        )}
      </p>
      <Button variant="outline" className="mt-5" onClick={onRetry}>
        <RotateCw size={15} /> Try again
      </Button>
    </div>
  );
}
