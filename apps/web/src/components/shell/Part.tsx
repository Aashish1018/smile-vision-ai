import type { ReactNode } from "react";
import { Gummy } from "@/components/Gummy";
import type { Act } from "@/stage/store";
import { useAct, type Subject } from "@/stage/useAct";
import { cn } from "@/lib/utils";

/** One part of a patient's page. While you're reading it, the jaw on the stage does `act`. */
export function Part({ id, act, subject, title, lead, className, children }: {
  id: string;
  act: Act;
  subject?: Subject;
  title: string[];
  lead?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useAct<HTMLElement>(act, subject);
  return (
    <section ref={ref} id={id} className={cn("part", className)}>
      <Gummy lines={title} className="part-title" />
      {lead && <p className="part-lead">{lead}</p>}
      {children}
    </section>
  );
}
