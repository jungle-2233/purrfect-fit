import { useRef } from "react";
import { useWornProduct, wearProduct } from "@/entities/product/wornProduct";
import type { CatalogProduct } from "../types";

/** 상품 카드의 버튼을 눌렀을 때 할 일. 옷은 강아지에게 입히거나 벗긴다. */
export function useCardAction(showNotice: (text: string) => void) {
  const wornProductId = useWornProduct();
  const stageRef = useRef<HTMLDivElement>(null);

  const onCardAction = ({ productId, actionLabel }: Pick<CatalogProduct, "productId" | "actionLabel">) => {
    if (actionLabel !== "입혀보기") {
      showNotice(`${actionLabel}는 준비 중이에요`);
      return;
    }
    if (productId === wornProductId) {
      wearProduct(null);
      return;
    }
    wearProduct(productId);
    // 좁은 화면에서는 강아지가 상품 위쪽에 있어 안 보일 수 있다
    requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };

  return { wornProductId, stageRef, onCardAction };
}
