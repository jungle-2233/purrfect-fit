"use client";

import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { useMockSession } from "@/entities/session/useMockSession";
import { getPersonalizedHomeItems, getPetSubtitle } from "../homeData";
import { HomeProductCard } from "./HomeProductCard";

export function HomePersonalizedSection() {
  const { session, pets, activePet, selectActivePet } = useMockSession();
  const items = getPersonalizedHomeItems(activePet);
  const petName = activePet?.name ?? "콩이";

  const handleCyclePet = () => {
    if (!session || pets.length < 2) {
      return;
    }

    const currentIdx = pets.findIndex((pet) => pet.petId === activePet?.petId);
    const nextPet = pets[(currentIdx + 1) % pets.length];
    selectActivePet(nextPet.petId);
  };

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
                ✦ {petName} 맞춤
              </span>
              <span className="text-[12px] text-[#8a7568]">에이전트 개인화 기준 연동</span>
            </div>
            <h2 className="mt-2 text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
              {activePet ? `${activePet.name}를 위한 맞춤 추천` : "우리 아이 맞춤 추천"}
            </h2>
            <p className="mt-1 text-[14px] text-foreground-muted">
              {getPetSubtitle(activePet)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {session && activePet ? (
              <button
                type="button"
                onClick={handleCyclePet}
                title="클릭해 다른 반려동물 기준으로 보기"
                className="flex items-center gap-2 rounded-full border border-[#e3d6ca] bg-white py-1.5 pl-1.5 pr-3.5 text-[13px] transition hover:border-brand"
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
            ) : (
              <Link
                href="/login"
                className="rounded-full border border-[#e3d6ca] bg-white px-4 py-2 text-[13px] font-bold text-brand hover:border-brand"
              >
                반려동물 선택하기
              </Link>
            )}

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
