"use client";

import Link from "next/link";
import { useMockSession } from "@/entities/session/useMockSession";
import { HeaderMenu } from "./HeaderMenu";
import { BellIcon, PawIcon } from "./icons";
import { elapsed, noticeSource } from "./notifications/inbox";
import { useInbox } from "./notifications/useInbox";

function fitPanel(panel: HTMLDivElement | null) {
  if (!panel) return;
  function fit(box: HTMLDivElement) {
    box.style.marginLeft = "";
    const { left, right } = box.getBoundingClientRect();
    const limit = document.documentElement.clientWidth - 12;
    box.style.marginLeft = Math.max(12 - left, Math.min(0, limit - right)) + "px";
  }
  const resize = () => fit(panel);
  resize();
  window.addEventListener("resize", resize);
  return () => window.removeEventListener("resize", resize);
}

export function NotificationMenu({ isText = false }) {
  const { session, restoring } = useMockSession();
  return (
    <InboxMenu key={session?.userId ?? "guest"} isText={isText}
      signedIn={!!session} restoring={!!restoring} />
  );
}

function InboxMenu({ isText, signedIn, restoring }: {
  isText: boolean; signedIn: boolean; restoring: boolean;
}) {
  const { data, now, pending, error, refresh, loadPage, open } = useInbox(signedIn);
  const count = data?.unreadCount ?? 0;
  const icon = (
    <span className={isText
      ? "grid size-11 place-items-center rounded-full hover:bg-white/60 [[aria-expanded=true]_&]:bg-white/70"
      : "grid place-items-center"}>
      <span className="relative">
        <BellIcon className="size-[22px] text-brand" />
        {count > 0 && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#d9291c] ring-2 ring-white" />}
      </span>
    </span>
  );
  return (
    <HeaderMenu label={count ? "알림, 읽지 않은 알림 " + count + "개" : "알림"}
      button={icon} onOpen={refresh} panelRef={fitPanel}
      panelClass="left-1/2 w-[min(304px,calc(100vw-24px))] -translate-x-1/2 whitespace-normal">
      {(close) => (
        <div className="max-h-[min(60dvh,420px)] overflow-y-auto overscroll-contain text-foreground">
          {!signedIn && !restoring ? (
            <Link href="/login" onClick={close} className="block p-4 text-center text-sm text-brand">
              로그인하고 알림 확인하기
            </Link>
          ) : (
            <>
              {error && (
                <div role="alert" className="p-3 text-center leading-5">
                  {error}
                  {!data && <button type="button" className="ml-2 underline" onClick={refresh}>다시 시도</button>}
                </div>
              )}
              {!error && !data && <p role="status" className="p-4 text-center">알림을 불러오고 있어요</p>}
              {data?.items.length === 0 && !error && (
                <p className="p-4 text-center text-foreground-muted">아직 새 알림이 없어요</p>
              )}
              <ul className="space-y-1">
                {data?.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => open(item, close)}
                      aria-disabled={!!pending} aria-busy={pending === item.id}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-surface-muted focus-visible:outline-offset-[-2px] ${item.readAt ? "" : "bg-[#faf1e9]"}`}>
                      <span className={`grid size-9 shrink-0 place-items-center rounded-full text-brand ${item.readAt ? "bg-surface" : "bg-[#ecd6c6]"}`}>
                        <PawIcon className="w-[18px]" />
                      </span>
                      <span className="min-w-0">
                        <span className="sr-only">{item.readAt ? "읽음" : "안 읽음"}</span>
                        <span className={`block text-[13px] leading-5 [overflow-wrap:anywhere] ${item.readAt ? "font-medium" : "font-bold"}`}>{item.message}</span>
                        <span className="mt-0.5 block text-xs text-foreground-muted">
                          {noticeSource(item.type)} · <time dateTime={item.createdAt}>{elapsed(item.createdAt, now)}</time>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {data && (data.page > 1 || data.hasMore) && (
                <nav aria-label="알림 목록 페이지" className="flex justify-between p-3 text-sm">
                  <button type="button" disabled={data.page <= 1 || !!pending}
                    className="text-brand disabled:opacity-50" onClick={() => loadPage(data.page - 1)}>
                    최신 알림 쪽
                  </button>
                  <button type="button" disabled={!data.hasMore || !!pending}
                    className="text-brand disabled:opacity-50" onClick={() => loadPage(data.page + 1)}>
                    이전 알림 보기
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </HeaderMenu>
  );
}
