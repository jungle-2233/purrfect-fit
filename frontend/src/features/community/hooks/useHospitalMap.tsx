import { useId, useState, type ReactNode } from "react";
import { scrollToId } from "../scroll";

/** 안내 카드의 버튼을 누르면 카드 바로 아래에 주변 동물병원 지도를 펼친다. 다시 누르면 접는다. 지도가 보일 자리가 모자랄 때만 화면을 내린다. */
export function useHospitalMap(hospitals: ReactNode) {
  const cardId = useId();
  const [isOpen, setIsOpen] = useState(false);
  function toggle() {
    setIsOpen(!isOpen);
    const bottom = document.getElementById(cardId)?.getBoundingClientRect().bottom ?? 0;
    if (!isOpen && bottom > window.innerHeight / 2) requestAnimationFrame(() => scrollToId(cardId));
  }
  return {
    cardId,
    button: { type: "button" as const, "aria-expanded": isOpen, onClick: toggle, children: isOpen ? "지도 접기" : "주변 동물병원 찾아보기" },
    map: isOpen && <div className="min-w-0">{hospitals}</div>,
  };
}
