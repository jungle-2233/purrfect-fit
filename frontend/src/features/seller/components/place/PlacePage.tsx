"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { SellerPlace } from "../../placeTypes";
import { SellerFrame } from "../SellerFrame";
import { plainButton } from "./fields";
import { usePlace } from "./PlaceContext";

type Props = {
  title: string | ((place: SellerPlace) => string);
  activeHref: string;
  children: (place: SellerPlace, setPlace: (place: SellerPlace) => void) => ReactNode;
};

/** 가게가 있어야 쓸 수 있는 화면의 틀 */
export function PlacePage({ title, activeHref, children }: Props) {
  const { place, isUnknown, setPlace } = usePlace();

  if (!place) {
    return (
      <SellerFrame title={isUnknown ? "가게 정보를 불러오지 못했어요" : "등록한 가게가 없어요"} activeHref={activeHref}>
        <section className="grid justify-items-start gap-3 rounded-2xl border border-(--line) bg-white p-6 text-sm text-(--sub)">
          <p>{isUnknown ? "잠시 후 화면을 새로고침해 주세요." : "미용실이나 호텔을 등록한 계정에서 쓰는 화면이에요."}</p>
          <Link href="/seller" className={plainButton}>홈으로 가기</Link>
        </section>
      </SellerFrame>
    );
  }

  return (
    <SellerFrame title={typeof title === "string" ? title : title(place)} storeName={place.name} activeHref={activeHref}>
      {children(place, setPlace)}
    </SellerFrame>
  );
}
