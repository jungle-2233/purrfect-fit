import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TrialNotice } from "./TrialNotice";
import { useReservationSubmit } from "../hooks/useReservationSubmit";
import { won, type Quote, type QuotePlace, type QuoteRequest } from "../quote";

type ReviewProps = {
  place: QuotePlace;
  petName: string;
  serviceName: string;
  request: QuoteRequest;
  requestNote?: string;
  quote: Quote & { estimatedPrice: number };
  onEdit: () => void;
};

const primary = "min-h-12 rounded-xl bg-brand px-4 text-sm font-bold text-white hover:bg-brand-hover disabled:opacity-60";

export function ReservationReview({ place, petName, serviceName, request, requestNote, quote, onEdit }: ReviewProps) {
  const [requirementsRead, setRequirementsRead] = useState(false);
  const [policyRead, setPolicyRead] = useState(false);
  const [application, setApplication] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { submit, pending, receipt, error } = useReservationSubmit();

  useEffect(() => heading.current?.focus(), [application, receipt]);

  const requirements = place.requirements ?? [];
  const policy = place.cancelPolicy ?? null;
  const canContinue = (!requirements.length || requirementsRead) && (!policy || policyRead);
  const hospital = place.categories?.includes("hospital");
  const hotel = "checkInDate" in request;
  const title = receipt ? (receipt.status === "confirmed" ? "예약이 확정됐어요" : "예약 신청을 접수했어요") :
    application ? "예약 신청 내용 확인" : "이용 조건과 취소 규정";

  return (
    <div className="grid gap-5">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold">
        {title}
      </h2>
      {receipt && place.trialAvailable && <TrialNotice />}
      <dl className="grid gap-2 rounded-xl bg-surface-muted p-4 text-sm">
        <ReviewRow label="업체" value={place.name} />
        <ReviewRow label="반려견" value={petName} />
        <ReviewRow label="서비스" value={serviceName} />
        {"startAt" in request ? (
          <ReviewRow label="방문 일정" value={request.startAt.slice(0, 16).replace("T", " ") + " (한국 시간)"} />
        ) : <>
          <ReviewRow label="입실" value={[request.checkInDate, place.checkInTime?.slice(0, 5)].filter(Boolean).join(" ")} />
          <ReviewRow label="퇴실" value={[request.checkOutDate, place.checkOutTime?.slice(0, 5)].filter(Boolean).join(" ")} />
        </>}
        {quote.options.map((option) => (
          <ReviewRow key={option.optionId} label={option.name} value={won(option.amount)} />
        ))}
        {requestNote && <ReviewRow label="증상 및 요청사항" value={requestNote} />}
        <ReviewRow label={receipt ? "예약 요금" : "예상 요금"} value={hospital ? "진료 후 결정" : won(receipt?.totalPrice ?? quote.estimatedPrice)} />
        {quote.bookingMode && <ReviewRow label="확정 방식" value={quote.bookingMode === "auto" ? "즉시 확정" : "판매자 승인 후 확정"} />}
        {quote.durationMinutes != null && <ReviewRow label="예상 소요 시간" value={`${quote.durationMinutes}분`} />}
        {quote.nights != null && <ReviewRow label="숙박 기간" value={`${quote.nights}박`} />}
      </dl>
      {receipt ? (
        <div className="grid gap-3 text-sm" role="status">
          <ReviewRow label="예약 번호" value={receipt.reservationId} />
          {receipt.approvalExpiresAt && <ReviewRow label="판매자 승인 기한" value={new Intl.DateTimeFormat("ko-KR", {
            timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short",
          }).format(new Date(receipt.approvalExpiresAt))} />}
          <Link href={`/my-page/reservations/${receipt.reservationId}`} className="min-h-11 justify-self-start py-2 font-bold text-brand underline underline-offset-4">예약 상세 보기</Link>
        </div>
      ) : application ? (
        <>
          {!hospital && !!quote.onSiteFeeNotes.length && (
            <section className="grid gap-1 text-sm" aria-label="현장 확인 비용">
              <h3 className="font-bold">현장 확인 비용 · 예상 합계에서 제외</h3>
              <ul className="list-disc space-y-1 pl-4">
                {quote.onSiteFeeNotes.map((note, i) => <li key={i}>{note}</li>)}
              </ul>
            </section>
          )}
          {error && <p role="alert" className="rounded-xl border border-surface-border p-3 text-sm text-brand">{error}</p>}
          {!quote.bookingMode && <p role="status" className="text-sm text-foreground-muted">업체의 예약 확정 방식을 확인할 수 없어요.</p>}
          {place.trialAvailable && <TrialNotice />}
          <button type="button" disabled={pending || !canContinue || !quote.bookingMode} className={primary}
            onClick={() => void submit({
              ...request,
              ...(requestNote && { requestNote }),
              placeId: place.placeId,
              reviewedQuote: quote,
              requirements,
              cancelPolicy: policy,
              requirementsAccepted: requirementsRead,
              cancelPolicyAccepted: policyRead,
              ...(hotel && { checkInTime: place.checkInTime, checkOutTime: place.checkOutTime }),
            })}>
            {pending ? "예약 신청 중…" : "예약 신청하기"}
          </button>
          <div className="flex flex-wrap justify-between gap-3 text-sm font-bold text-brand">
            <button type="button" disabled={pending} onClick={() => setApplication(false)} className="min-h-11 underline underline-offset-4 disabled:opacity-60">동의 내용 다시 보기</button>
            <button type="button" disabled={pending} onClick={onEdit} className="min-h-11 underline underline-offset-4 disabled:opacity-60">견적 조건 수정</button>
          </div>
        </>
      ) : (
        <>
          <section className="grid gap-3 rounded-xl border border-surface-border p-4 text-sm">
            <h3 className="font-bold">이용 조건</h3>
            {requirements.length ? (
              <>
                <ul className="list-disc space-y-1 pl-4 leading-6">
                  {requirements.map((requirement, i) => <li key={i} className="whitespace-pre-line">{requirement}</li>)}
                </ul>
                <Agreement checked={requirementsRead} onChange={setRequirementsRead}>이용 조건을 읽고 동의합니다.</Agreement>
              </>
            ) : <p className="text-foreground-muted">업체가 등록한 이용 조건이 없어요.</p>}
          </section>
          <section className="grid gap-3 rounded-xl border border-surface-border p-4 text-sm">
            <h3 className="font-bold">취소 규정</h3>
            {policy ? (
              <>
                <p className="whitespace-pre-line leading-6">{policy}</p>
                <Agreement checked={policyRead} onChange={setPolicyRead}>취소 규정을 읽고 동의합니다.</Agreement>
              </>
            ) : <p className="text-foreground-muted">업체가 등록한 취소 규정이 없어요.</p>}
          </section>
          <button type="button" disabled={!canContinue} onClick={() => setApplication(true)} className={primary}>
            예약 신청 내용 확인
          </button>
          <button type="button" onClick={onEdit} className="min-h-11 justify-self-start text-sm font-bold text-brand underline underline-offset-4">
            견적으로 돌아가기
          </button>
        </>
      )}
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-4">
    <dt className="shrink-0 text-foreground-muted">{label}</dt>
    <dd className="min-w-0 text-right font-semibold">{value}</dd>
  </div>;
}

function Agreement({ checked, onChange, children }: {
  checked: boolean; onChange: (checked: boolean) => void; children: string;
}) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold text-brand">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)}
      className="size-5 shrink-0 accent-brand" />
    {children}
  </label>;
}
