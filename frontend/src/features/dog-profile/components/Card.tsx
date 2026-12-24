import type { ReactNode } from "react";

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex flex-col rounded-2xl border border-(--line) bg-white p-5"
    >
      <h2 className="mb-3 text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function Note({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <p
      className={`rounded-[10px] px-3 py-2.5 text-xs leading-[19px] whitespace-pre-line ${
        strong ? "bg-(--notice) text-(--brand)" : "bg-(--field) text-(--sub)"
      }`}
    >
      {children}
    </p>
  );
}

export function ErrorText({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-xs font-bold text-(--danger)">
      {children}
    </p>
  );
}
