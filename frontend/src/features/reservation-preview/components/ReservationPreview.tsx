"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BellIcon, PawIcon } from "@/components/icons";
import { usePreview } from "../hooks/usePreview";
import { destination, schedule, states, type Kind, type Venues } from "../scenarios";
import { BookingDetail } from "./BookingDetail";

const pill = "rounded-full border border-surface-border px-4 py-2 text-sm font-bold";
const tab = "flex items-center gap-2 border-b-[3px] border-transparent py-4 font-bold aria-[current=page]:border-brand";
const panel = "rounded-3xl bg-white p-5 shadow-pawfit-sm";

export function ReservationPreview({ venues, pictures, mine }: {
  venues: Venues; pictures: Record<Kind, ReactNode>; mine: string;
}) {
  const model = usePreview(venues);
  const { history, kind, current, selected, unread, scene, back } = model;
  const error = scene === "error";
  const blank = scene === "empty";
  const count = blank || error ? 0 : unread.length;
  const title = history ? "예약 내역" : "예약 알림";
  return <main className="mx-auto w-full max-w-6xl px-4 pb-16 text-brand md:px-8">
    <nav aria-label="예약 메뉴" className="flex items-center gap-5 border-y border-brand/10 text-sm md:gap-9 md:text-base">
      <Link className={tab} href={destination(false,kind)} aria-current={!history ? "page" : undefined}>
        <span className="relative"><BellIcon className="size-5"/>
          {count > 0 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[#d75140] ring-2 ring-background"/>}
        </span>예약 알림
      </Link>
      <Link className={tab} href={destination(true,kind)} aria-current={history ? "page" : undefined}>예약 내역</Link>
      <Link className="ml-auto font-semibold" href={mine}>내 업체 후기 ›</Link>
    </nav>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-2 md:mt-9">
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}
        {!history && count > 0 && <span className="ml-2 inline-block rounded-full bg-brand px-2.5 py-1 align-middle text-sm text-white" aria-label={count+"건 미확인"}>{count}</span>}
      </h1>
      <span className="text-xs text-foreground-muted">미리보기 · 실제 예약에는 영향이 없어요</span>
    </div>
    {model.warning && <p role="alert">브라우저 저장소를 사용할 수 없어 새로고침하면 변경 내용이 사라질 수 있어요.</p>}
    <div className="my-5 flex flex-wrap items-center gap-2">
      {(["all","grooming","hotel"] as const).map(key => <Link key={key} href={destination(history,key)}
        aria-current={key === kind ? "true" : undefined}
        className={pill + (kind === key ? " bg-brand text-white" : " bg-white hover:bg-surface")}>
        {key === "all" ? "전체" : venues[key].label}
      </Link>)}
      {!history && count > 0 && <button className="ml-auto cursor-pointer p-2 text-sm font-semibold hover:underline" onClick={model.readAll}>모두 읽음</button>}
    </div>
    {error || blank ? <section className={panel+" py-16 text-center"}>
      <PawIcon className="mx-auto mb-4 w-10 text-[#c7a898]"/>
      <h2 className="mb-5 text-lg font-bold">{error ? title+"을 불러오지 못했어요" : history ? "아직 예약 내역이 없어요" : "아직 도착한 예약 알림이 없어요"}</h2>
      <Link href={back} className={pill}>{error ? "다시 시도" : "예시로 돌아가기"}</Link>
    </section> : <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
      <section aria-label={title+" 목록"} className={(selected ? "hidden lg:block " : "") + (history ? "" : panel+" !p-2")}>
        <ul className={history ? "space-y-3" : "space-y-1"}>
          {model.visible.map(row => {
            const venue = venues[row.kind];
            const fresh = !history && unread.some(item=>item.id===row.id);
            const active = row.id === current.id;
            const state = states[row.stage];
            return <li key={row.id}>
              <Link href={destination(history,kind,row.id)} scroll={false} onClick={() => model.open(row.id)}
                aria-current={active ? "true" : undefined}
                className={"flex items-start gap-3 border-2 transition-colors hover:border-brand-soft " +
                  (history ? "rounded-3xl bg-white p-5 " : "rounded-2xl p-3 sm:p-4 ") +
                  (fresh ? "bg-[#faf1e9] " : "") + (active ? "border-transparent lg:border-brand" : "border-transparent")}>
                <span className={"relative grid size-10 shrink-0 place-items-center rounded-full " +
                  (row.kind === "hotel" ? "bg-[#eeecff] text-[#62628e]" : "bg-[#f6dfcf] text-[#ac603b]")}>
                  <PawIcon className="w-5"/>
                  {fresh && <span className="absolute right-0 top-0 size-2.5 rounded-full bg-[#d75140] ring-2 ring-white"><span className="sr-only">미확인</span></span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-1">
                    <strong>{venue.name}</strong>
                    <span className={"rounded-full px-2 py-1 text-xs font-bold "+state.tone}>{state.title}</span>
                  </span>
                  <span className="mt-1 block text-sm leading-6">{history ? venue.service : row.reason ?? state.message}</span>
                  <span className="mt-1 block text-xs leading-5 text-foreground-muted">{venue.label} · {schedule(row)}{!history && " · " + row.ago}</span>
                </span>
              </Link>
            </li>;
          })}
        </ul>
      </section>
      <div className={(selected ? "" : "hidden ")+"lg:sticky lg:top-5 lg:block"}>
        <Link className="mb-3 inline-block py-2 text-sm font-bold lg:hidden" href={back}>← {title} 목록</Link>
        <BookingDetail key={current.id} row={current} venue={venues[current.kind]} picture={pictures[current.kind]}
          reviewed={model.reviewed} cancel={model.cancel}/>
      </div>
    </div>}
    <div className="mt-6 flex flex-wrap justify-end gap-4 text-xs text-foreground-muted">
      <Link href={back+"&state=empty"} className="underline">빈 화면</Link>
      <Link href={back+"&state=error"} className="underline">오류 화면</Link>
      <button className="cursor-pointer underline" onClick={model.reset}>알림·예약 초기화</button>
    </div>
  </main>;
}
