"use client";

import Link from "next/link";
import { type Alternative, findAlternatives, noPickReason, similarText, verdictIds } from "../alternatives";
import { useMemberDog } from "../hooks/useMemberDog";
import { useSnackVerdicts } from "@/entities/product/useSnackVerdicts";
import { isEdible } from "../petFit";
import { usedExampleIngredients } from "../productInfo";
import type { MemberDog } from "../types";
import { comparisonFit, type ComparisonProduct as Product } from "../alternatives";
import { useComparisonSummaries } from "../hooks/useComparisonSummaries";
import { AlternativeCards, OriginalProduct } from "./AlternativeCards";
import { AlternativeTable } from "./AlternativeTable";

function Summary({ best, dog }: { best: Alternative; dog: MemberDog }) {
  if (!best.fit?.recommended) return <p className="rounded-2xl bg-warn-soft p-5 text-sm">{noPickReason(best, dog)}</p>;
  return (
    <div className="rounded-2xl border border-safe/20 bg-safe-soft p-5">
      <p className="text-lg font-black text-safe">{best.item.name} 상품을 먼저 추천해요</p>
      <p className="mt-1 text-sm">{similarText(best.item, best.fit)}</p>
    </div>
  );
}

function ProfileGuide({ loggedIn, productId }: { loggedIn: boolean; productId: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border p-5 text-sm">
      <p>{loggedIn ? "아이 프로필을 등록하면" : "로그인하면"} 알레르기와 비슷한 아이의 후기도 비교해 드려요.</p>
      <Link href={loggedIn ? "/dog-profile" : `/login?next=/products/${productId}/alternatives`} className="font-bold text-safe underline">
        {loggedIn ? "프로필 등록하기" : "로그인하기"}
      </Link>
    </div>
  );
}

/** 원래 사던 상품 대신 살 수 있는 상품. 고르는 데 필요한 것만 먼저 보이고 나머지는 펼쳐 본다. */
export function AlternativeCompare({ item, others }: { item: Product; others: Product[] }) {
  const { loggedIn, profile } = useMemberDog();
  const verdicts = useSnackVerdicts(profile.status === "ready" ? profile.dog : null, verdictIds(item, others));
  const summaries = useComparisonSummaries(profile.status === "ready" ? profile.dog : null, [item, ...others]);
  if (profile.status === "loading") return <p role="status" className="mt-6 text-sm">우리 아이 정보를 확인하는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="mt-6 text-sm text-danger">아이 프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;

  if (!verdicts) return <p role="status" className="mt-6 text-sm">알레르기 원료를 확인하는 중이에요.</p>;

  const { dog } = profile;
  const { picked, excluded } = findAlternatives(item, dog, verdicts, others, summaries);

  return (
    <div className="mt-6 space-y-5">
      <OriginalProduct item={item} />
      {picked.length > 0 ? (
        <>
          {!dog ? <ProfileGuide loggedIn={loggedIn} productId={item.productId} />
            : summaries[picked[0].item.productId] === undefined ? <p role="status">비슷한 아이 후기를 확인하고 있어요.</p>
            : summaries[picked[0].item.productId] === null ? <p role="alert">비슷한 아이 후기를 불러오지 못했어요.</p>
            : <Summary best={picked[0]} dog={dog} />}
          <AlternativeCards original={item} choices={picked} dogName={dog?.name} />
          <AlternativeTable item={item} columns={[{ item, fit: dog && comparisonFit(item, dog, verdicts, summaries) }, ...picked]} />
        </>
      ) : (
        <div className="rounded-2xl border border-surface-border p-10 text-center">
          <p className="font-bold">지금은 대신 살 수 있는 상품이 없어요</p>
          <Link href="/shop" className="mt-4 inline-block text-sm font-bold text-safe underline">홈으로</Link>
        </div>
      )}
      {excluded.length > 0 && (
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm">
          <b className="text-danger">알레르기 원료가 들어 있어 뺐어요</b> · {excluded.map(({ name }) => name).join(", ")}
        </p>
      )}
      <p className="text-xs text-foreground-muted">
        {usedExampleIngredients(verdicts, dog) && " 일부 상품은 예시 원료로 판정했어요."}{isEdible(item) && " 새로 먹일 때는 포장지의 전체 원료를 확인하고 조금씩 주세요."}
      </p>
    </div>
  );
}
