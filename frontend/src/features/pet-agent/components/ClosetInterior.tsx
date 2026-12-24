import { CARD_AREA, CARD_GRID, SHELF_HEIGHT, closetFade } from "../closetLayout";
import { HORIZONTAL_GRAIN, VERTICAL_GRAIN, WOOD_COLOR } from "../closetWood";
import { ClosetHanger } from "./ClosetHanger";

const ROD_STYLE = {
  backgroundImage: "linear-gradient(#f6ecdf, #dcc7ad 55%, #c5ab8c)",
  boxShadow: "0 3px 5px rgba(92,61,38,0.18)",
};

const SHELF_STYLE = {
  backgroundColor: WOOD_COLOR,
  backgroundImage: `linear-gradient(rgba(255,255,255,0.5), rgba(255,255,255,0) 35%, rgba(120,86,56,0.16)), ${HORIZONTAL_GRAIN}`,
};

// 옷걸이는 첫 줄 카드에만 건다. 한 줄에 놓이는 카드가 1개 → 2개(sm) → 3개(lg)로 늘어난다.
const FIRST_ROW_HANGER = ["", "hidden sm:block", "hidden lg:block"];

interface ClosetInteriorProps {
  isVisible: boolean;
  /** 옷장에 놓인 카드 수. 이만큼 선반과 옷걸이를 그린다. */
  itemCount: number;
}

/** 카드 뒤에서 함께 스크롤되는 나뭇결, 옷 봉, 선반. 넘치는 부분은 잘라낸다. */
export function ClosetShelves({ isVisible, itemCount }: ClosetInteriorProps) {
  return (
    <div
      aria-hidden
      className={`absolute inset-0 overflow-clip ${CARD_AREA} ${closetFade(isVisible)}`}
      style={{ backgroundImage: VERTICAL_GRAIN }}
    >
      <div className="absolute inset-x-0 top-[7px] h-[7px]" style={ROD_STYLE} />
      <div className={CARD_GRID}>
        {Array.from({ length: itemCount }, (_, index) => (
          <div
            key={index}
            className="relative"
            style={{ height: `calc(var(--card-height) + ${SHELF_HEIGHT}px)` }}
          >
            <div
              className="absolute bottom-0 -left-[1000px] w-[3000px]"
              style={{ ...SHELF_STYLE, height: SHELF_HEIGHT }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 카드 앞에서 첫 줄 카드를 집고 있는 옷걸이 */
export function ClosetHangers({ isVisible, itemCount }: ClosetInteriorProps) {
  return (
    <div aria-hidden className={`absolute inset-x-0 top-0 ${CARD_AREA} ${closetFade(isVisible)}`}>
      <div className={CARD_GRID}>
        {FIRST_ROW_HANGER.slice(0, itemCount).map((className) => (
          <div key={className} className={`relative ${className}`}>
            <ClosetHanger />
          </div>
        ))}
      </div>
    </div>
  );
}
