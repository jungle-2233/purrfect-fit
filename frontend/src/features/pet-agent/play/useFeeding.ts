import { useState } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";
import type { ShoppingProduct } from "../types";
import { foodReaction } from "./dogReaction";
import { foodLook } from "./foodLook";

/** 누른 음식을 강아지 앞에 떨어뜨린다. 냄새를 맡고, 안전하다고 확인된 것만 먹는다. foodId는 지금 먹는 상품이다. */
export function useFeeding() {
  const { stage } = useShownStage();
  const [foodId, setFoodId] = useState<string>();

  function toggleFed(item: ShoppingProduct) {
    if (foodId === item.productId) {
      stage?.stopFeeding();
      setFoodId(undefined);
      return;
    }
    const look = foodLook(item), reaction = foodReaction(item.allergy);
    if (!stage) return;
    if (!look) {
      stage.react("puzzled");
      setFoodId(undefined);
      return;
    }
    setFoodId(reaction === "sniff" ? item.productId : undefined);
    void stage.feed(look, reaction).finally(() => setFoodId((now) => (now === item.productId ? undefined : now)));
  }

  return { foodId, toggleFed };
}
