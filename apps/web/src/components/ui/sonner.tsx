import { Toaster as Sonner } from "sonner";

/** Short messages, in the app's own look. `app.css` puts them on the stage, where they cover nothing you'd read. */
export function Toaster() {
  return (
    <Sonner
      position="top-center"
      toastOptions={{
        classNames: { toast: "!rounded-[1.6rem] !border-0 !bg-primary !px-5 !py-3.5 !font-[inherit] !text-[0.95rem] !text-primary-foreground !shadow-none" },
      }}
    />
  );
}
