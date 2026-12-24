"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { UserIcon } from "./icons";

const button = "flex shrink-0 cursor-pointer items-center gap-1.5 hover:opacity-80";
const icon = <UserIcon className="size-5 text-brand" />;

/** 로그인 전에는 로그인, 로그인하면 마이페이지로 간다. 마이페이지에서 누르면 로그아웃 메뉴를 연다. */
export function MyMenu() {
  const { session, logout } = useMockSession();
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);

  const loginHref =
    pathname && pathname !== "/" && pathname !== "/login" && pathname !== "/signup"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  if (!session) return <Link href={loginHref} className={button}>{icon}로그인</Link>;
  if (pathname !== "/my-page") return <Link href="/my-page" className={button}>{icon}마이</Link>;

  return (
    <div
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape") setIsOpen(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={button}>
        {icon}마이
      </button>
      {isOpen && (
        <div className="shadow-pawfit absolute top-full right-0 z-40 mt-3 w-32 rounded-2xl border border-surface-border bg-white p-2">
          <button
            type="button"
            onClick={() => {
              logout();
              router.push("/");
            }}
            className="w-full cursor-pointer rounded-xl px-3 py-2 text-center hover:bg-surface-muted"
          >
            로그아웃
          </button>
        </div>
      )}
    </div>
  );
}
