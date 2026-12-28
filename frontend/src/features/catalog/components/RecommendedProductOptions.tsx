"use client";

import type { ReactNode } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import { useMemberDog } from "../hooks/useMemberDog";
import { useSizeVerdict } from "@/entities/product/useSizeVerdict";
import type { MemberDog } from "../types";
import { ProductOptions } from "./ProductOptions";
import { SizeVerdictContent, useMeasureSaveFocus } from "./SizeVerdictCard";

export function RecommendedProductOptions({ item, petId, sizeId, needsCheck, checkAction, children }: {
  item: PurchaseProduct;
  petId: string;
  sizeId?: string;
  needsCheck?: boolean;
  checkAction?: string;
  children?: ReactNode;
}) {
  const { profile } = useMemberDog();
  if (profile.status === "loading") return <p role="status">추천받은 반려견을 확인하고 있어요.</p>;
  if (profile.status === "ready" && profile.dog?.petId === petId) {
    const notice = needsCheck
      ? <p role="status">펫 에이전트에서 확인이 필요했던 항목: {checkAction || "상품 치수와 옵션을 확인해 주세요."}</p>
      : null;
    if (needsCheck && item.option !== "사이즈") {
      return <ProductOptions item={item} initialSizeId={null}>{notice}{children}</ProductOptions>;
    }
    return <VerifiedOptions item={item} dog={profile.dog} sizeId={sizeId} needsCheck={needsCheck}>
      {notice}
      {children}
    </VerifiedOptions>;
  }
  return <ProductOptions item={item} initialSizeId={null}>
    <p role="status">추천받은 반려견을 확인하지 못했어요. 옵션을 고르기 전에 확인해 주세요.</p>
    {children}
  </ProductOptions>;
}

function VerifiedOptions({ item, dog, sizeId, needsCheck, children }: {
  item: PurchaseProduct;
  dog: MemberDog;
  sizeId?: string;
  needsCheck?: boolean;
  children?: ReactNode;
}) {
  const state = useSizeVerdict(dog, item.productId);
  const measureSaveFocus = useMeasureSaveFocus();
  if (state.status === "loading") return <p role="status">추천받은 사이즈를 다시 확인하고 있어요.</p>;
  if (state.status === "failed") {
    return <ProductOptions item={item} initialSizeId={null}>
      <p role="status">사이즈를 확인하지 못했어요. 새로고침해 주세요.</p>
      {children}
    </ProductOptions>;
  }
  const stillFits = state.verdict.sizes.some(size => size.sizeId === sizeId && size.verdict === "fit");
  const inStock = !item.soldOut && item.options.some(option => option.sizeId === sizeId && option.stock > 0);
  return (
    <ProductOptions item={item} initialSizeId={!needsCheck && stillFits && inStock ? sizeId : null}>
      {!needsCheck && !stillFits && <p role="status">추천받은 사이즈가 지금도 맞는지 확인할 수 없어요. 최신 판정을 봐 주세요.</p>}
      <SizeVerdictContent
        item={item} dog={dog} verdict={state.verdict}
        selectedSizeId={sizeId} needsCheck={needsCheck} {...measureSaveFocus}
      />
      {children}
    </ProductOptions>
  );
}
