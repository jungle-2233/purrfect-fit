import type { ReactNode } from "react";
import Link from "next/link";
import { useConfirm } from "@/components/useConfirm";
import { action, states, type Booking, type Venue } from "../scenarios";

function Info({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-4 py-2 text-sm">
    <dt className="shrink-0 text-foreground-muted">{label}</dt>
    <dd className="text-right font-semibold">{children}</dd>
  </div>;
}

export function BookingDetail({ row, venue, reviewed, picture, cancel }: {
  row: Booking; venue: Venue; reviewed: boolean; picture: ReactNode; cancel: () => void;
}) {
  const { confirm, dialog } = useConfirm();
  const hotel = row.kind === "hotel";
  const state = states[row.stage];
  const button = action(row.stage, reviewed);
  const pending = row.stage === "pending";
  async function ask() {
    if (await confirm(pending ? "예약 신청을 철회할까요?" : "예약을 취소할까요?",
      pending ? "신청 철회" : "예약 취소", {
        detail: venue.name + " · " + row.start + "\n미리보기 예약만 변경돼요.",
        cancelLabel: "그대로 두기", isDanger: true,
      })) cancel();
  }
  return <article className="rounded-3xl bg-white p-5 shadow-pawfit-sm md:p-7" aria-label="예약 상세">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xl font-bold">예약 상세</h2>
      <span role="status" className={"rounded-full px-3 py-1 text-sm font-bold "+state.tone}>{state.title}</span>
    </div>
    <div className="my-5 flex items-center gap-4">
      <div className="w-28 shrink-0 overflow-hidden rounded-2xl [&_svg]:h-24 [&_svg]:w-auto [&_svg]:max-w-none [&_svg]:relative [&_svg]:left-1/2 [&_svg]:-translate-x-1/2">{picture}</div>
      <div><p className="text-xs font-semibold text-foreground-muted">{venue.label} · 성수동</p>
        <h3 className="my-1 text-lg font-bold">{venue.name}</h3>
        <p className="text-sm">{venue.service}</p>
      </div>
    </div>
    {(row.reason || row.deadline || row.stage === "user" || row.stage === "withdrawn" || row.stage === "no_show") &&
      <div className={"mb-5 rounded-2xl px-4 py-3 text-sm leading-6 "+state.tone}>
        <strong>{row.deadline ? "승인 기한 · " + row.deadline : row.stage === "rejected" ? "거절 사유" :
          row.reason ? "취소 사유" : state.message}</strong>
        {row.reason && <p>{row.reason}</p>}
        {row.deadline && <p>기한까지 업체가 수락하지 않으면 자동 취소돼요.</p>}
      </div>}
    <dl className="border-y border-surface-border py-3">
      <Info label="반려견">콩이 · 말티즈 · 3.2kg</Info>
      {hotel ? <>
        <Info label="입실">{row.start}</Info>
        <Info label="퇴실">{row.end}</Info>
      </> : <>
        <Info label="방문 일시">{row.start}</Info>
        <Info label="종료 예정">{row.end.slice(-5)} · 120분</Info>
      </>}
      <Info label={hotel ? "숙박 요금" : "미용 서비스"}>{hotel ? "45,000원 × 2박" : venue.service}</Info>
    </dl>
    <div className="flex items-center justify-between py-5 font-bold">
      예약 당시 견적 <span className="text-xl">{venue.price}</span>
    </div>
    {button && (row.stage === "completed" ?
      <Link className="block rounded-2xl bg-brand p-4 text-center font-bold text-white hover:bg-brand-hover" href={venue.write}>{button}</Link> :
      <button className="w-full cursor-pointer rounded-2xl border border-surface-border py-3 text-sm font-bold hover:bg-surface" onClick={ask}>{button}</button>)}
    {dialog}
  </article>;
}
