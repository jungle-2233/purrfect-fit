"use client";

import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import type { FavoritePlace } from "@/entities/place/favorites";
import { usePlaceFavorites } from "@/entities/place/usePlaceFavorites";
import { useMockSession } from "@/entities/session/useMockSession";

const circle = "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-surface-border bg-white/95 shadow-sm hover:bg-surface-muted disabled:cursor-wait";

export function PlaceHeart({ place }: { place: FavoritePlace }) {
  const { session, restoring } = useMockSession();
  if (restoring) return <span className={circle} aria-hidden="true" />;
  if (!session) return (
    <Link href={"/login?next=" + encodeURIComponent("/nearby/" + place.placeId)}
      aria-label="로그인하고 업체 찜하기" className={circle}>
      <HeartIcon filled={false} />
    </Link>
  );
  return <MemberHeart key={session.userId} place={place} />;
}

function MemberHeart({ place }: { place: FavoritePlace }) {
  const { places, saving, failed, retry, error, toggle } = usePlaceFavorites();
  const liked = places?.some(item => item.placeId === place.placeId) ?? false;
  if (failed) return (
    <button type="button" onClick={retry} className="rounded-full bg-white px-3 py-2 text-xs font-bold shadow">
      찜 다시 불러오기
    </button>
  );
  return (
    <div className="relative">
      <button type="button" className={circle} aria-pressed={liked}
        aria-label={place.name + (liked ? " 찜 해제" : " 찜하기")}
        disabled={!places || saving} onClick={() => toggle(place)}>
        <HeartIcon filled={liked} />
      </button>
      {error && <p role="alert" className="absolute top-12 right-0 z-10 w-52 rounded-xl bg-white p-3 text-sm shadow">{error}</p>}
    </div>
  );
}
