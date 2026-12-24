import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { api, ApiError, type Scan } from "@/lib/api";

/** A public link to the two photos and the score. Off until the patient agrees, and off again whenever they like. */
export function ShareControl({ scan }: { scan: Scan }) {
  const qc = useQueryClient();
  const [consent, setConsent] = useState(false);
  const link = scan.share_token ? `${window.location.origin}/share/${scan.share_token}` : null;

  const mutation = useMutation({
    mutationFn: (enabled: boolean) => api.share(scan.id, enabled, enabled && consent),
    onSuccess: (updated) => {
      qc.setQueryData(["scan", scan.id], updated);
      setConsent(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Couldn't update sharing."),
  });

  if (link)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 basis-60 truncate rounded-full bg-secondary px-5 py-3 text-sm">{link}</code>
        <Button onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copied"))}>
          <Copy /> Copy link
        </Button>
        <Button variant="secondary" onClick={() => mutation.mutate(false)} disabled={mutation.isPending}>
          Stop sharing
        </Button>
      </div>
    );
  return (
    <div className="space-y-4">
      <label className="flex max-w-[52ch] items-start gap-3">
        <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-1 size-5" />I consent to these images
        being viewable by anyone with the link.
      </label>
      <Button onClick={() => mutation.mutate(true)} disabled={!consent || mutation.isPending}>
        Create link
      </Button>
    </div>
  );
}
