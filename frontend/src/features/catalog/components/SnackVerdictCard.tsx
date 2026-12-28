"use client";

import type { PurchaseProduct } from "@/entities/product/api";
import { useMemberDog } from "../hooks/useMemberDog";
import { isEdible } from "../petFit";
import { hasExampleIngredients } from "../productInfo";
import { VerdictCard } from "./VerdictCard";

/** 콩이 화면의 상품 창에 보여 주는 알레르기 판정. 먹는 상품이 아니면 아무것도 보여 주지 않는다. */
export function SnackVerdictCard({ item }: { item: PurchaseProduct }) {
  const { loggedIn, profile } = useMemberDog();
  if (!isEdible(item)) return null;
  if (profile.status === "loading") return <p role="status">우리 아이 정보를 확인하는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="text-danger">아이 프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;
  return (
    <>
      <VerdictCard productId={item.productId} dog={profile.dog} loggedIn={loggedIn} />
      {hasExampleIngredients(item.productId) && (
        <p className="text-xs text-foreground-muted">이 상품의 원료는 화면 확인용 예시라 실제 상품과 다를 수 있어요.</p>
      )}
    </>
  );
}
