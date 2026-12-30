import { useEffect, useRef } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { useCart } from "@/entities/cart/useCart";
import type { useTryOn } from "../try-on/useTryOn";
import { stopWaiting } from "../miss-you/waiting";
import { sizeReaction } from "./dogReaction";

/** 장바구니에 담으면 신나서 뛰고, 옷을 입히면 입은 사이즈의 판정에 맞는 몸짓을 한다. */
export function useDogReactions(tryOn: ReturnType<typeof useTryOn>, still: boolean) {
  const { stage, isLent } = useShownStage();
  useEffect(() => stopWaiting(sessionStorage), []); // 강아지를 보러 왔으니 쇼핑 화면으로 마중 나가지 않는다

  // 상품 창에 빌려 준 동안에는 장난감을 치우고, 강아지를 끌면 쓰다듬는 대신 돌아가게 한다.
  useEffect(() => {
    stage?.showToys(!still && !isLent);
  }, [stage, still, isLent]);

  const { count, ready } = useCart();
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (before.current !== null && count > before.current) stage?.cheer();
    before.current = count;
  }, [stage, count, ready]);

  const { outfit, verdict, isDressing } = tryOn;
  const reacted = useRef<object | null>(null); // 판정을 나중에 다시 받아도 한 번 입을 때 한 번만 한다
  useEffect(() => {
    if (!stage || !outfit || isDressing || reacted.current === outfit) return;
    const size = verdict?.sizes.find(({ sizeLabel }) => sizeLabel === outfit.sizeLabel);
    if (!size) return;
    reacted.current = outfit;
    stage.react(sizeReaction(size));
  }, [stage, outfit, verdict, isDressing]);
}
