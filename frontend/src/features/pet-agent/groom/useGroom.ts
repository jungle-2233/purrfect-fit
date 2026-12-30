import { useState } from "react";
import { CUTS } from "@/components/dog-3d/groom/cuts";

export type CutId = keyof typeof CUTS;

const TOO_SHORT = 0.17; // 모양을 채우지 못한 털이 이보다 많으면 컷이 잘 드러나지 않는다

/** 고른 컷과 미용 칸을 여닫는 일. 칸을 닫아도 강아지는 미용한 모습 그대로 있다. */
export function useGroom() {
  const [isOpen, setIsOpen] = useState(false);
  const [cutId, setCutId] = useState<CutId | null>();
  const [short, setShort] = useState(0);
  return {
    isOpen,
    /** 원래 모습이면 null */
    cutId: cutId ?? null,
    /** 강아지에게 넘길 컷. 미용 칸을 한 번도 안 열었으면 undefined */
    cut: cutId ? CUTS[cutId] : cutId,
    /** 털이 짧은 강아지라 컷이 잘 드러나지 않는지 */
    isTooShort: Boolean(cutId) && short > TOO_SHORT,
    pick: setCutId,
    onGroomed: setShort,
    toggle: () => {
      setIsOpen((now) => !now);
      setCutId((now) => now ?? null); // 3D가 자를 준비를 미리 해 두어, 처음 누른 컷도 바로 바뀐다
    },
    close: () => setIsOpen(false),
  };
}
