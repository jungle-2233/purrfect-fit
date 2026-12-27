"use client";

import type { ReactNode } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import { useMemberDog } from "../hooks/useMemberDog";
import { useSizeVerdict } from "../hooks/useSizeVerdict";
import type { MemberDog } from "../types";
import { ProductOptions } from "./ProductOptions";
import { SizeVerdictContent } from "./SizeVerdictCard";

export function RecommendedProductOptions({ item, petId, sizeId, children }: {
  item: PurchaseProduct;
  petId: string;
  sizeId: string;
  children?: ReactNode;
}) {
  const { profile } = useMemberDog();
  if (profile.status === "loading") return <p role="status">추천받은 반려견을 확인하고 있어요.</p>;
  if (profile.status === "ready" && profile.dog?.petId === petId) {
    return <VerifiedOptions item={item} dog={profile.dog} sizeId={sizeId}>{children}</VerifiedOptions>;
  }
  return <ProductOptions item={item} initialSizeId={null}>
    <p role="status">추천받은 반려견을 확인하지 못했어요. 옵션을 고르기 전에 확인해 주세요.</p>
    {children}
  </ProductOptions>;
}

function VerifiedOptions({ item, dog, sizeId, children }: {
  item: PurchaseProduct;
  dog: MemberDog;
  sizeId: string;
  children?: ReactNode;
}) {
  const state = useSizeVerdict(dog, item.productId);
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
    <ProductOptions item={item} initialSizeId={stillFits && inStock ? sizeId : null}>
      {!stillFits && <p role="status">추천받은 사이즈가 지금도 맞는지 확인할 수 없어요. 최신 판정을 봐 주세요.</p>}
      <SizeVerdictContent item={item} dog={dog} verdict={state.verdict} selectedSizeId={sizeId} />
      {children}
    </ProductOptions>
  );
}
