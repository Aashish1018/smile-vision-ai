import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, NO_SERVER } from "@/lib/api";

/** What a page shows when its data didn't arrive, so a stopped API never looks like an empty list. */
export function PageError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const offline = error instanceof ApiError && error.code === "unreachable";
  return (
    <div role="alert">
      <h1 className="text-4xl font-extrabold tracking-[-0.045em]">{offline ? error.message : "This didn't load"}</h1>
      <p className="part-lead">
        {offline && NO_SERVER ? (
          "The landing page works in full, but this page needs the SmileOS server, which only runs on our own computers for now"
        ) : offline ? (
          <>
            This page needs it, so start it with <code>docker compose up</code> and try again
          </>
        ) : error instanceof ApiError ? (
          error.message
        ) : (
          "Something went wrong, please try again"
        )}
      </p>
      {!(offline && NO_SERVER) && (
        <Button className="mt-7" onClick={onRetry}>
          <RotateCw /> Try again
        </Button>
      )}
    </div>
  );
}
