import { useId, useState, type ReactNode } from "react";
import { scrollToId } from "../scroll";

/** 안내 카드의 버튼을 누르면 카드 바로 아래에 주변 동물병원 지도를 펼친다. 다시 누르면 접는다. */
export function useHospitalMap(hospitals: ReactNode) {
  const cardId = useId();
  const [isOpen, setIsOpen] = useState(false);
  function toggle() {
    setIsOpen(!isOpen);
    if (!isOpen) requestAnimationFrame(() => scrollToId(cardId));
  }
  return {
    cardId,
    button: { type: "button" as const, "aria-expanded": isOpen, onClick: toggle, children: isOpen ? "지도 접기" : "주변 동물병원 찾아보기" },
    map: isOpen && <div className="min-w-0">{hospitals}</div>,
  };
}
