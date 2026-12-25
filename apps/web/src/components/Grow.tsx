import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A text field that's always as tall as its words. An invisible copy of them holds it open (see `.grow` in app.css). */
export function Grow({ className, value, ...props }: ComponentProps<"textarea"> & { value: string }) {
  return (
    <span className={cn("grow-field", className)} data-value={`${value || props.placeholder || ""}\n`}>
      <textarea rows={1} value={value} {...props} />
    </span>
  );
}
