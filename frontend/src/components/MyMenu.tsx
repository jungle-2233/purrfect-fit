"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";
import { HeaderMenu } from "./HeaderMenu";
import { UserIcon } from "./icons";

const icon = <UserIcon className="size-[22px] text-brand" />;

/** 로그인 전에는 로그인, 로그인하면 마이페이지로 간다. 마이페이지에서 누르면 로그아웃 메뉴를 연다. */
export function MyMenu() {
  const { session, logout } = useMockSession();
  const pathname = usePathname();
  const router = useRouter();

  const loginHref =
    pathname && pathname !== "/" && pathname !== "/login" && pathname !== "/signup"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  if (!session) {
    return (
      <Link href={loginHref} className="flex shrink-0 items-center gap-1.5 hover:opacity-80">
        {icon}로그인
      </Link>
    );
  }
  if (pathname !== "/my-page") {
    return <Link href="/my-page" aria-label="마이페이지" title="마이페이지" className="hover:opacity-80">{icon}</Link>;
  }
  return (
    <HeaderMenu label="마이" button={icon}>
      {() => (
        <button
          type="button"
          onClick={() => {
            logout();
            router.push("/");
          }}
          className="w-full cursor-pointer rounded-xl px-3 py-2 text-center font-bold hover:bg-surface-muted"
        >
          로그아웃
        </button>
      )}
    </HeaderMenu>
  );
}
