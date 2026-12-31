"use client";

import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { LoginCard } from "@/components/LoginCard";
import { usePlaceFavorites } from "@/entities/place/usePlaceFavorites";
import { useMockSession } from "@/entities/session/useMockSession";
import { MyPageFrame } from "./MyPageFrame";

const labels = { grooming: "미용", hotel: "호텔", hospital: "동물병원" };
const action = "inline-block rounded-full bg-brand px-5 py-3 text-sm font-bold text-white hover:bg-brand-hover";

export function PlaceFavoritesPage() {
  const { session, restoring } = useMockSession();
  return (
    <MyPageFrame title="찜한 업체">
      {restoring ? <p role="status">로그인 정보를 확인하고 있어요.</p> : session ?
        <Favorites key={session.userId} /> :
        <LoginCard next="/my-page/place-favorites">로그인하면 찜한 업체를 확인할 수 있어요.</LoginCard>}
    </MyPageFrame>
  );
}

function Favorites() {
  const { places, saving, failed, retry, error, toggle } = usePlaceFavorites();
  return (
    <section aria-label="찜한 업체 목록" className="rounded-2xl border border-surface-border bg-white p-5 sm:p-7">
      <div className="flex items-center justify-between border-b-2 border-brand pb-3">
        <h2 aria-live="polite" className="text-lg font-bold">전체 {places?.length}</h2>
        <Link href="/nearby" className="text-sm font-bold text-brand hover:underline">내 주변 보기 →</Link>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {failed ? (
        <div className="space-y-4 py-12 text-center">
          <p role="alert">찜한 업체를 불러오지 못했어요.</p>
          <button type="button" className={action} onClick={retry}>다시 시도</button>
        </div>
      ) : !places ? <p role="status" className="py-12 text-center">찜한 업체를 불러오고 있어요.</p>
        : places.length ? (
          <ul className="divide-y divide-surface-border">
            {places.map(place => (
              <li key={place.placeId} className="flex items-center gap-3 py-5">
                <Link href={"/nearby/" + place.placeId} className="group min-w-0 flex-1">
                  <div className="flex flex-wrap gap-1">
                    {place.categories.map(c => <span key={c} className="rounded-full bg-surface-muted px-3 py-1 text-xs font-bold text-brand">{labels[c]}</span>)}
                  </div>
                  <h3 className="mt-2 text-lg font-bold break-words group-hover:underline">{place.name}</h3>
                  <p className="mt-1 text-sm text-foreground-muted">{place.address}</p>
                </Link>
                <button type="button" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-surface-border hover:bg-surface-muted disabled:opacity-50"
                  aria-label={place.name + " 찜 해제"} disabled={saving} onClick={() => toggle(place)}>
                  <HeartIcon filled />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 py-14 text-center">
            <p className="text-lg font-bold">아직 찜한 업체가 없어요</p>
            <p className="text-sm text-foreground-muted">업체 상세에서 하트를 누르면 여기에 모여요.</p>
            <Link href="/nearby" className={action}>내 주변 업체 찾기</Link>
          </div>
        )}
    </section>
  );
}
