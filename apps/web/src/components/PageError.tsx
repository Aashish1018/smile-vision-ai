import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";

/** What a page shows when its data didn't arrive, so a stopped API never looks like an empty list. */
export function PageError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const offline = error instanceof ApiError && error.code === "unreachable";
  return (
    <div role="alert">
      <h1 className="text-4xl font-extrabold tracking-[-0.045em]">{offline ? "The SmileOS API isn't running." : "This didn't load."}</h1>
      <p className="part-lead">
        {offline ? (
          <>
            This page needs it. Start it with <code>docker compose up</code>, then try again.
          </>
        ) : error instanceof ApiError ? (
          error.message
        ) : (
          "Something went wrong. Please try again."
        )}
      </p>
      <Button className="mt-7" onClick={onRetry}>
        <RotateCw /> Try again
      </Button>
    </div>
  );
}
