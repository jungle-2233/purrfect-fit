import Link from "next/link";

export const reservationCard = "min-w-0 rounded-2xl border border-(--line) bg-white p-5 break-keep [overflow-wrap:anywhere]";

export function ReservationLoadState({ error, returnTo, onRetry }: {
  error: "login" | "missing" | "failed" | undefined; returnTo: string; onRetry: () => void;
}) {
  return (
    <div className={reservationCard}>
      {error === "login" ? (
        <><p>예약 내역을 보려면 로그인해 주세요.</p>
          <Link href={`/login?next=${encodeURIComponent(returnTo)}`} className="mt-3 inline-block font-bold text-(--brand) underline">로그인</Link></>
      ) : error === "missing" ? <p role="status">예약을 찾을 수 없어요.</p> :
        error === "failed" ? (
          <><p role="alert">예약 정보를 불러오지 못했어요.</p>
            <button type="button" onClick={onRetry} className="mt-3 font-bold text-(--brand) underline">다시 시도</button></>
        ) : <p role="status">예약 정보를 불러오고 있어요.</p>}
    </div>
  );
}
