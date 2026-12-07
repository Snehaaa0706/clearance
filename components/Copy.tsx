"use client";
import { useState } from "react";

export function Copy({ text, children, label }: { text: string | (() => string | Promise<string>); children: React.ReactNode; label?: string }) {
  const [state, set] = useState<"" | "Copied" | "Could not copy">("");
  return (
    <button
      type="button"
      className="quiet"
      aria-label={state ? undefined : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
          set("Copied");
        } catch {
          set("Could not copy");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      <span aria-live="polite">{state || children}</span>
    </button>
  );
}

/** Something you have to paste into a form, next to the sentence that asks for it. */
export function Value({ label, text }: { label: string; text: string }) {
  return (
    <div className="value">
      <span>{label}</span>
      <code>{text}</code>
      <Copy text={text} label={`Copy ${label}`}>Copy</Copy>
    </div>
  );
}
