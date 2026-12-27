"use client";

import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { productImage } from "@/entities/product/api";
import { useHomeRecommendations } from "../hooks/useHomeRecommendations";
import { HomeProductCard } from "./HomeProductCard";

const PERSONALIZED_BENEFITS = [
  {
    badge: "✓",
    badgeClass: "bg-safe-soft text-safe",
    title: "사이즈 자동 판단",
    description: "가슴·등 실측 기준으로 S·M·L 여유분까지 비교해요.",
  },
  {
    badge: "✓",
    badgeClass: "bg-safe-soft text-safe",
    title: "구매 가능한 사이즈",
    description: "잘 맞는 사이즈 중 지금 구매할 수 있는 옷을 보여드려요.",
  },
  {
    badge: "3D",
    badgeClass: "bg-surface-muted text-brand",
    title: "가상 피팅 확인",
    description: "구매 전에 옷장 화면에서 핏과 길이를 미리 확인해요.",
  },
] as const;

function LoggedOutPersonalizedSection() {
  return (
    <section
      id="for-pet"
      className="scroll-mt-[98px] border-y border-[#e7d7c8] bg-personalized py-12 md:scroll-mt-[126px]"
    >
      <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#e3d2c2] bg-white px-2.5 py-0.5 text-[11px] font-bold text-brand">
                ✦ 우리 아이 맞춤
              </span>
              <span className="text-[12px] text-[#8a7568]">회원 전용 개인화 기준</span>
            </div>
            <h2 className="mt-2 text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
              우리 아이에게 딱 맞는 상품만 골라드려요
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              우리 아이 치수를 등록하면 맞는 옷과 추천 이유를 바로 확인할 수 있어요.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/signup"
              className="rounded-full bg-brand px-5 py-2.5 text-[13px] font-bold text-white transition hover:bg-brand-hover"
            >
              내 아이 등록하고 시작하기 ›
            </Link>
            <Link
              href="/login"
              className="rounded-full border border-[#e3d6ca] bg-white px-4 py-2.5 text-[13px] font-bold text-brand transition hover:border-brand"
            >
              로그인
            </Link>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-3 lg:gap-4">
          {PERSONALIZED_BENEFITS.map((benefit) => (
            <div
              key={benefit.title}
              className="rounded-[12px] border border-[#e7d7c8] bg-white p-5"
            >
              <span
                className={`inline-flex size-8 items-center justify-center rounded-[10px] text-[12px] font-black ${benefit.badgeClass}`}
              >
                {benefit.badge}
              </span>
              <h3 className="mt-3 text-[15px] font-bold text-[#1f1917]">{benefit.title}</h3>
              <p className="mt-1 text-[13px] leading-[1.5] text-foreground-muted">
                {benefit.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PetRegistrationSection() {
  return (
    <section
      id="for-pet"
      className="scroll-mt-[98px] border-y border-[#e7d7c8] bg-personalized py-12 md:scroll-mt-[126px]"
    >
      <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
        <div className="rounded-[14px] border border-[#e7d7c8] bg-white p-6 sm:flex sm:items-center sm:justify-between sm:gap-6">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#e3d2c2] bg-personalized px-2.5 py-0.5 text-[11px] font-bold text-brand">
              ✦ 우리 아이 맞춤
            </span>
            <h2 className="mt-2 text-[22px] font-black tracking-[-0.025em] text-[#1f1917]">
              우리 아이를 등록하고 맞는 옷을 찾아보세요
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              목둘레·가슴둘레·등길이를 등록하면 맞는 사이즈와 재고를 확인해 드려요.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-0 sm:justify-end">
            <Link
              href="/dog-profile"
              className="rounded-full bg-brand px-4 py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover"
            >
              새 아이 등록 ›
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomePersonalizedSection() {
  const profile = useDogProfile();
  if (profile.status !== "ready") {
    return (
      <section id="for-pet" className="border-y border-[#e7d7c8] bg-personalized py-12">
        <p role="status" className="mx-auto max-w-[1280px] px-5 text-sm text-foreground-muted lg:px-8">
          {profile.status === "loading" ? "반려견 프로필을 확인하고 있어요." : "반려견 프로필을 불러오지 못했어요."}
        </p>
      </section>
    );
  }
  if (profile.needsLogin) return <LoggedOutPersonalizedSection />;
  if (!profile.dog) return <PetRegistrationSection />;
  return <PetRecommendations dog={profile.dog} />;
}

function PetRecommendations({ dog }: { dog: DogProfile }) {
  return (
    <section
      id="for-pet"
      className="scroll-mt-[98px] border-y border-[#e7d7c8] bg-personalized py-14 md:scroll-mt-[126px]"
    >
      <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#e3d2c2] bg-white px-2.5 py-0.5 text-[11px] font-bold text-brand">
                ✦ {dog.name} 맞춤
              </span>
            </div>
            <h2 className="mt-2 text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
              {dog.name} 맞춤 추천
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              등록한 치수로 맞는 옷과 구매 가능한 사이즈를 찾아드려요.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-full border border-[#e3d6ca] bg-white py-1.5 pl-1.5 pr-3.5 text-[13px]">
              <span className="flex size-7 items-center justify-center overflow-hidden rounded-full bg-brand-soft">
                {dog.photoUrl ? (
                  <AssetImage src={dog.photoUrl} alt="" width={28} height={28} className="size-7 object-cover" />
                ) : <PawIcon className="w-4 text-brand" />}
              </span>
              <span className="font-bold text-[#1f1917]">{dog.name}</span>
              {dog.breed && <span className="text-[#786b63]">{breedName(dog.breed)}</span>}
              {dog.weightKg !== null && <span className="text-[#786b63]">{dog.weightKg}kg</span>}
            </div>

            <Link
              href="/pet-agent"
              className="rounded-full bg-brand px-4 py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover"
            >
              조건 더 물어보기 ›
            </Link>
          </div>
        </div>

        <HomeRecommendationCards dog={dog} />
      </div>
    </section>
  );
}

function HomeRecommendationCards({ dog }: { dog: DogProfile }) {
  const { state, retry } = useHomeRecommendations(dog);
  const messageStyle = "mt-6 text-sm text-foreground-muted";
  if (state.status === "loading") {
    return <p role="status" className={messageStyle}>맞는 옷을 찾고 있어요.</p>;
  }
  if (state.status === "failed") {
    return (
      <div className={messageStyle}>
        <p role="alert">맞춤 추천을 불러오지 못했어요.</p>
        <button type="button" onClick={retry} className="mt-2 font-bold text-brand underline">다시 불러오기</button>
      </div>
    );
  }
  const { feed } = state;
  if (feed.recommended.length === 0) {
    return (
      <div className={messageStyle}>
        <p role="status">{feed.blockedByReason}</p>
        {feed.needsProfileMeasurements ? (
          <Link href="/dog-profile" className="mt-2 inline-block font-bold text-brand underline">치수 입력하기</Link>
        ) : (
          <Link href="/products?category=clothes" className="mt-2 inline-block font-bold text-brand underline">의류 둘러보기</Link>
        )}
      </div>
    );
  }
  return (
    <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
      {feed.recommended.map((item) => (
        <HomeProductCard
          key={item.productId}
          product={{
            ...item,
            imageUrl: productImage(item),
            imageFit: "contain",
            price: `${item.price.toLocaleString("ko-KR")}원`,
          }}
          personalized
          reason={item.reasons[0]}
          action="buy_detail"
          recommendation={{
            petId: feed.petId,
            sizeId: item.size.recommendedSizeId,
            sizeLabel: item.size.recommendedSizeLabel,
          }}
        />
      ))}
    </div>
  );
}
