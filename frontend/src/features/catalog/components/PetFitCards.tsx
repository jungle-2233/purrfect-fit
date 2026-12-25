"use client";

import { useMemberDog } from "../hooks/useMemberDog";
import { EXAMPLE_INGREDIENTS } from "../exampleIngredients";
import { judge } from "../ingredients";
import { withParticle } from "../particle";
import { isEdible, petFit, resultLabels } from "../petFit";
import type { Product } from "../types";
import { VerdictCard } from "./VerdictCard";

/** 구매 버튼 위에 보여 주는 알레르기 판정과 비슷한 아이 후기 요약 */
export function PetFitCards({ item }: { item: Product }) {
  const { loggedIn, profile } = useMemberDog();
  if (profile.status === "loading") return <p role="status" className="mt-4 text-sm">우리 아이 정보를 확인하는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="mt-4 text-sm text-danger">아이 프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;

  const { dog } = profile;
  const fit = dog && petFit(item, dog);

  return (
    <div className="mt-4 space-y-3">
      {isEdible(item) && <VerdictCard verdict={judge(EXAMPLE_INGREDIENTS[item.productId] ?? null, dog).verdict} dog={dog} loginHref={loggedIn ? null : `/login?next=/products/${item.productId}`} />}
      {dog && fit && fit.similar.length > 0 && (
        <a href="#reviews" className="block rounded-2xl bg-[#f5f8f5] px-5 py-4 hover:bg-safe-soft">
          <b className="text-safe">
            {withParticle(dog.name, "과", "와")} 비슷한 {fit.similar.length}마리 중 {fit.goodCount}마리 {resultLabels(item).good} (예시)
          </b>
          <p className="mt-1 text-sm">{fit.similar[0].breed} {fit.similar[0].weightKg}kg · “{fit.similar[0].text}”</p>
        </a>
      )}
    </div>
  );
}
