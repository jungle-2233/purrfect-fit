import { useState } from "react";
import { CUTS } from "@/components/dog-3d/groom/cuts";
import type { CutId } from "./cutsFor";

/** 고른 컷과 미용 칸을 여닫는 일. 칸을 닫아도 강아지는 미용한 모습 그대로 있다. breed는 프로필에 적힌 견종의 이름 */
export function useGroom(breed: string | null) {
  const [isOpen, setIsOpen] = useState(false);
  const [cutId, setCutId] = useState<CutId | null>();
  return {
    breed,
    isOpen,
    /** 원래 모습이면 null */
    cutId: cutId ?? null,
    /** 강아지에게 넘길 컷. 미용 칸을 한 번도 안 열었으면 undefined */
    cut: cutId ? CUTS[cutId] : cutId,
    pick: setCutId,
    toggle: () => {
      setIsOpen((now) => !now);
      setCutId((now) => now ?? null); // 3D가 자를 준비를 미리 해 두어, 처음 누른 컷도 바로 바뀐다
    },
    close: () => setIsOpen(false),
  };
}
