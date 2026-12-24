"use client";

import Link from "next/link";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import type { MyInquiry, MyReview } from "../types";
import { ActivityCards } from "./ActivityCards";
import { MyPageMenu } from "./MyPageMenu";
import { PetCard } from "./PetCard";
import { Shortcuts } from "./Shortcuts";
import { StandardCards } from "./StandardCards";

export function MyPage({ reviews, inquiries }: { reviews: MyReview[]; inquiries: MyInquiry[] }) {
  const state = useDogProfile();

  if (state.status === "loading") return <p role="status">마이페이지를 불러오는 중이에요.</p>;
  if (state.status === "failed") {
    return <p role="alert">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  }
  const { dog } = state;

  return (
    <>
      <h1 className="mb-6 text-[26px] leading-8 font-bold">마이페이지</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
        <MyPageMenu />
        <div className="grid min-w-0 gap-4">
          {dog ? (
            <>
              <PetCard dog={dog} />
              <StandardCards dog={dog} />
            </>
          ) : (
            <section className="flex flex-col items-center gap-3 rounded-2xl border border-(--line) bg-white px-6 py-14 text-center">
              <h2 className="text-[22px] font-bold">아직 등록한 아이가 없어요</h2>
              <p className="text-sm text-(--sub)">프로필을 등록하면 옷 사이즈와 간식 원료가 맞는지 알려 드려요.</p>
              <Link href="/dog-profile" className="rounded-[14px] bg-(--brand) px-5 py-3 text-sm font-bold text-white">
                프로필 등록하기
              </Link>
              <p className="text-[13px] text-(--sub)">치수와 알레르기는 몰라도 괜찮아요. 나중에 넣을 수 있어요.</p>
            </section>
          )}
          {/* 예시 후기와 문의는 등록한 아이가 있을 때만 보여 준다. */}
          <ActivityCards reviews={dog ? reviews : []} inquiries={dog ? inquiries : []} />
          <Shortcuts dogName={dog?.name} />
        </div>
      </div>
    </>
  );
}
