"use client";

import Link from "next/link";
import { LoginCard } from "@/components/LoginCard";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMyReviews } from "../hooks/useMyReviews";
import type { FrequentPurchase, MyInquiry } from "../types";
import { ActivityCards } from "./ActivityCards";
import { FrequentSection } from "./FrequentSection";
import { MyPageFrame } from "./MyPageFrame";
import { PetCard } from "./PetCard";
import { Shortcuts } from "./Shortcuts";
import { StandardCards } from "./StandardCards";

export function MyPage({ inquiries, frequentExamples }: { inquiries: MyInquiry[]; frequentExamples: FrequentPurchase[] }) {
  const state = useDogProfile();
  const { reviews } = useMyReviews();

  if (state.status === "loading") return <p role="status">마이페이지를 불러오는 중이에요.</p>;
  if (state.status === "failed") {
    return <p role="alert">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  }
  const { dog, needsLogin } = state;

  return (
    <MyPageFrame title="마이페이지">
      {dog ? (
        <>
          <PetCard dog={dog} />
          <StandardCards dog={dog} />
        </>
      ) : needsLogin ? (
        <LoginCard next="/my-page">로그인하면 아이 정보와 맞춤 기준을 볼 수 있어요.</LoginCard>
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
      {/* 예시 구매와 후기, 문의는 등록한 아이가 있을 때만 보여 준다. */}
      <FrequentSection examples={dog ? frequentExamples : []} limit={3} />
      <ActivityCards reviews={reviews.filter((review) => dog || !review.isExample)} inquiries={dog ? inquiries : []} />
      <Shortcuts dogName={dog?.name} />
    </MyPageFrame>
  );
}
