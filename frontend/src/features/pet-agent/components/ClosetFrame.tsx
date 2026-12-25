import { closetFade } from "../closetLayout";
import { VERTICAL_GRAIN, WOOD_BACK_COLOR, WOOD_COLOR } from "../closetWood";

const FRAME_STYLE = {
  backgroundColor: WOOD_COLOR,
  backgroundImage: VERTICAL_GRAIN,
  boxShadow:
    "0 6px 18px rgba(92,61,38,0.1), inset 0 1px 0 rgba(255,255,255,0.55), inset 0 0 0 1px rgba(120,86,56,0.12)",
};

const BACK_STYLE = {
  backgroundColor: WOOD_BACK_COLOR,
  backgroundImage:
    "repeating-linear-gradient(90deg, rgba(120,86,56,0.13) 0 1px, rgba(255,255,255,0.22) 1px 2px, transparent 2px 25%)",
  boxShadow: "inset 0 8px 16px -4px rgba(92,61,38,0.2), inset 0 0 14px rgba(92,61,38,0.12)",
};

/** 카드 뒤에 깔리는 옷장 바깥 틀과 뒤판. 상품을 스크롤해도 움직이지 않는다. */
export function ClosetFrame({ isVisible }: { isVisible: boolean }) {
  return (
    <div
      aria-hidden
      className={`absolute inset-0 rounded-[14px] p-[8px] ${closetFade(isVisible)}`}
      style={FRAME_STYLE}
    >
      <div className="size-full rounded-[6px]" style={BACK_STYLE} />
    </div>
  );
}
