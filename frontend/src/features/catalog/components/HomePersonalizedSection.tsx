"use client";

import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import type { MockPetProfile } from "@/entities/pet/types";
import { useMockSession } from "@/entities/session/useMockSession";
import { getPersonalizedHomeItems, getPetSubtitle } from "../homeData";
import { HomeProductCard } from "./HomeProductCard";

const PERSONALIZED_BENEFITS = [
  {
    badge: "✓",
    badgeClass: "bg-safe-soft text-safe",
    title: "사이즈 자동 판단",
    description: "가슴·등 실측 기준으로 S·M·L 여유분까지 비교해요.",
  },
  {
    badge: "!",
    badgeClass: "bg-danger-soft text-danger",
    title: "알레르기 원료 필터",
    description: "제외할 원료를 한 번 등록하면 간식·사료에서 걸러줘요.",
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
              가입 후 치수와 알레르기만 등록하면 상품마다 맞는 이유를 바로 알려드려요.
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

function PetSelectionSection({
  pets,
  onSelectPet,
}: {
  pets: MockPetProfile[];
  onSelectPet: (petId: string) => void;
}) {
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
              추천 기준이 될 반려동물을 선택해 주세요
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              {getPetSubtitle(null)}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-0 sm:justify-end">
            {pets.map((pet) => (
              <button
                key={pet.petId}
                type="button"
                onClick={() => onSelectPet(pet.petId)}
                className="cursor-pointer rounded-full border border-[#e3d6ca] bg-personalized px-4 py-2 text-[13px] font-bold text-brand transition hover:border-brand"
              >
                {pet.name} 선택
              </button>
            ))}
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
  const { session, pets, activePet, selectActivePet } = useMockSession();

  const handleCyclePet = () => {
    if (!session || pets.length < 2) {
      return;
    }

    const currentIdx = pets.findIndex((pet) => pet.petId === activePet?.petId);
    const nextPet = pets[(currentIdx + 1) % pets.length];
    selectActivePet(nextPet.petId);
  };

  if (!session) {
    return <LoggedOutPersonalizedSection />;
  }

  if (!activePet) {
    return <PetSelectionSection pets={pets} onSelectPet={selectActivePet} />;
  }

  const items = getPersonalizedHomeItems(activePet);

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
                ✦ {activePet.name} 맞춤
              </span>
              <span className="text-[12px] text-[#8a7568]">에이전트 개인화 기준 연동</span>
            </div>
            <h2 className="mt-2 text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
              {activePet.name}를 위한 맞춤 추천
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              {getPetSubtitle(activePet)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCyclePet}
              title="클릭해 다른 반려동물 기준으로 보기"
              className="flex cursor-pointer items-center gap-2 rounded-full border border-[#e3d6ca] bg-white py-1.5 pl-1.5 pr-3.5 text-[13px] transition hover:border-brand"
            >
              <AssetImage
                src="/figma-1223/kong-avatar.png"
                alt=""
                width={28}
                height={28}
                className="size-[28px] rounded-full object-cover"
              />
              <span className="font-bold text-[#1f1917]">{activePet.name}</span>
              <span className="text-[#786b63]">
                {activePet.ageYears}살 {activePet.breed} · {activePet.weightKg}kg
              </span>
              <span className="text-[10px] text-[#8b7e76]">▾</span>
            </button>

            <Link
              href="/pet-agent"
              className="rounded-full bg-brand px-4 py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover"
            >
              조건 더 물어보기 ›
            </Link>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
          {items.map((item) => (
            <HomeProductCard
              key={item.product.productId}
              product={item.product}
              personalized
              reason={item.reason}
              tone={item.tone}
              action={item.action}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
