"use client";

import { useTransition, type ReactNode, type MouseEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./loading.module.css";

export function ListTransition({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function navigate(event: MouseEvent | FormEvent, url: URL) {
    if (event.defaultPrevented || url.origin !== location.origin || url.pathname !== "/products") return;
    event.preventDefault();
    startTransition(() => router.push(url.pathname + url.search + url.hash));
  }

  function handleLink(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link || link.target || link.hasAttribute("download") || link.hash) return;
    navigate(event, new URL(link.href));
  }

  function handleSearch(event: FormEvent<HTMLDivElement>) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.getAttribute("role") !== "search") return;
    const url = new URL(form.action);
    url.searchParams.set("q", String(new FormData(form).get("q") ?? ""));
    navigate(event, url);
  }

  return (
    <div onClickCapture={handleLink} onSubmit={handleSearch} aria-busy={pending}>
      {children}
      {pending && (
        <div role="status" className={`${styles.delayed} pointer-events-none fixed inset-x-0 top-32 z-50 mx-auto flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-sm shadow-md`}>
          <span aria-hidden="true" className="size-4 rounded-full border-2 border-brand border-t-transparent motion-safe:animate-spin" />
          상품 목록을 업데이트하고 있어요.
        </div>
      )}
    </div>
  );
}
