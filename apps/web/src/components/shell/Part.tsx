import type { ReactNode } from "react";
import { Gummy } from "@/components/Gummy";
import type { Act } from "@/stage/store";
import { useAct } from "@/stage/useAct";
import { cn } from "@/lib/utils";

/** One part of a patient's page. While you're reading it, the jaw on the stage does `act`. */
export function Part({ id, act, title, lead, className, children }: {
  id: string;
  act: Act;
  title: string[];
  lead?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useAct<HTMLElement>(act);
  return (
    <section ref={ref} id={id} className={cn("part", className)}>
      <Gummy lines={title} className="part-title" />
      {lead && <p className="part-lead">{lead}</p>}
      {children}
    </section>
  );
}
