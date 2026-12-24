import { HORIZONTAL_GRAIN, VERTICAL_GRAIN, WOOD_BACK_COLOR, WOOD_COLOR } from "../closetWood";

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

const ROD_STYLE = {
  backgroundImage: "linear-gradient(#f6ecdf, #dcc7ad 55%, #c5ab8c)",
  boxShadow: "0 3px 5px rgba(92,61,38,0.18)",
};

const SHELF_STYLE = {
  backgroundColor: WOOD_COLOR,
  backgroundImage: `linear-gradient(rgba(255,255,255,0.5), rgba(255,255,255,0) 35%, rgba(120,86,56,0.16)), ${HORIZONTAL_GRAIN}`,
};

/** 카드 뒤에 깔리는 옷장 바깥 틀과 뒤판. 상품을 스크롤해도 움직이지 않는다. */
export function ClosetFrame() {
  return (
    <div aria-hidden className="absolute inset-0 rounded-[14px] p-[8px]" style={FRAME_STYLE}>
      <div className="size-full rounded-[6px]" style={BACK_STYLE} />
    </div>
  );
}

/** 뒤판 나뭇결과 옷 봉. 카드와 함께 스크롤된다. */
export function ClosetInside() {
  return (
    <div aria-hidden className="absolute inset-0" style={{ backgroundImage: VERTICAL_GRAIN }}>
      <div className="absolute inset-x-0 top-[7px] h-[7px]" style={ROD_STYLE} />
    </div>
  );
}

/** 카드 아래 선반. 옷장 폭 전체로 이어지고 넘치는 부분은 상품 칸이 잘라낸다. */
export function ClosetShelf() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute bottom-0 -left-[1000px] h-[12px] w-[3000px]"
      style={SHELF_STYLE}
    />
  );
}
