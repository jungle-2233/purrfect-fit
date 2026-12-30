import { useEffect, useState } from "react";
import type { DogAction } from "@/components/dog-3d/AnimatedDogViewer";
import { useShownStage } from "@/components/dog-3d/shownStage";
import type { ShoppingProduct } from "../types";
import { foodReaction } from "./dogReaction";

const REACTION_MS = 3300; // 냄새 맡기, 고개 돌리기, 갸웃하기가 끝날 때까지(animated/acts.js)

/**
 * 강아지에게 시킨 동작과 먹여 보는 상품. 먼저 알레르기 확인 결과에 맞는 몸짓을 하고, 안전하다고 확인된 것만 이어서 핥아 먹는다.
 * 동작이 끝나거나 다른 동작을 시키면 먹던 상품도 비운다. 3D가 시작을 알릴 때는 같은 동작이라 그대로 둔다.
 */
export function useFeeding() {
  const { stage } = useShownStage();
  const [motion, setMotion] = useState<{ action: DogAction | null; foodId?: string; next?: DogAction | null }>({ action: null });

  useEffect(() => {
    if (motion.next === undefined) return;
    const timer = setTimeout(() => setMotion(motion.next ? { action: motion.next, foodId: motion.foodId } : { action: null }), REACTION_MS);
    return () => clearTimeout(timer);
  }, [motion]);

  return {
    action: motion.action,
    foodId: motion.foodId,
    setAction: (action: DogAction | null) => setMotion((now) => (now.action === action ? now : { action })),
    toggleFed({ productId, allergy }: ShoppingProduct) {
      if (motion.foodId === productId) return setMotion({ action: null });
      const reaction = foodReaction(allergy);
      stage?.react(reaction);
      setMotion({ action: null, foodId: productId, next: reaction === "sniff" ? "lick" : null });
    },
  };
}
