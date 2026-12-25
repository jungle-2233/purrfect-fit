"use client";

import { useMemberDog } from "../hooks/useMemberDog";
import { isEdible, rankForPet } from "../petFit";
import type { Product } from "../types";
import { HomeProductCard } from "./HomeProductCard";
import { PetProductRow } from "./PetProductRow";

/** 로그인했고 아이 프로필이 있으면 맞춤 목록, 없으면 카드 목록을 보여 준다. */
export function ProductResults({ items }: { items: Product[] }) {
  const { profile } = useMemberDog();
  const dog = profile.status === "ready" ? profile.dog : null;

  if (!dog) {
    return (
      <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-4 lg:gap-x-5">
        {items.map((product) => <HomeProductCard key={product.productId} product={product} />)}
      </div>
    );
  }

  const avoids = dog.allergyStatus === "has" ? dog.allergies.join("·") : "";
  const facts = [avoids && `${avoids} 알레르기`, dog.breed, dog.weightKg !== null && `${dog.weightKg}kg`].filter(Boolean);
  const summary = avoids && items.some(isEdible)
    ? `${avoids} 알레르기를 확인하고, 몸무게가 비슷한 아이들의 후기를 모았어요.`
    : "몸무게가 비슷한 아이들의 후기를 모았어요.";

  return (
    <>
      <section aria-label="추천 요약" className="mt-7 rounded-2xl border border-safe/20 bg-safe-soft p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-bold text-safe">
          <span>{dog.name} 추천 요약</span>
          {facts.length > 0 && <span className="rounded-full bg-white/70 px-3 py-1 text-xs">{facts.join(" · ")}</span>}
        </div>
        <p className="mt-2 text-lg font-black">{summary}</p>
        <p className="mt-1 text-[13px] text-foreground-muted">
          {dog.weightKg === null
            ? "프로필에 몸무게를 넣으면 비슷한 아이들의 후기를 볼 수 있어요."
            : "몸무게 차이가 1kg 이하인 아이들이에요."} 원료와 후기는 화면 확인용 예시예요.
        </p>
      </section>
      <div className="mt-7 mb-3 flex items-center justify-between">
        <h2 className="text-xl font-black">상품 후보 {items.length}개</h2>
        <span className="text-[13px] font-bold text-safe">{dog.name} 추천순</span>
      </div>
      <ol className="space-y-3">
        {rankForPet(items, dog).map(({ item, fit }, index) => (
          <PetProductRow key={item.productId} item={item} fit={fit} rank={index + 1} dogName={dog.name} />
        ))}
      </ol>
    </>
  );
}
