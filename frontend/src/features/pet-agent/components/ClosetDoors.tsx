import { VERTICAL_GRAIN, WOOD_COLOR } from "../closetWood";
import { DOOR_MS, type DoorPhase } from "../hooks/useClosetDoor";
import styles from "./ClosetDoors.module.css";

const DOOR_STYLE = {
  backgroundColor: WOOD_COLOR,
  backgroundImage: VERTICAL_GRAIN,
  boxShadow: "inset 0 0 0 1px rgba(120,86,56,0.2), inset 0 1px 0 1px rgba(255,255,255,0.4)",
};

const PANEL_STYLE = {
  boxShadow:
    "inset 0 0 0 1px rgba(120,86,56,0.16), inset 2px 3px 6px rgba(92,61,38,0.14), 0 1px 0 1px rgba(255,255,255,0.4)",
};

const HANDLE_STYLE = {
  backgroundImage: "linear-gradient(90deg, #f3e8da, #c9b094 60%, #b39878)",
  boxShadow: "1px 3px 5px rgba(92,61,38,0.28)",
};

function Door({ side }: { side: "left" | "right" }) {
  const isLeft = side === "left";
  return (
    <div
      className={`absolute inset-y-0 w-1/2 ${
        isLeft ? "left-0 rounded-l-[14px]" : "right-0 rounded-r-[14px]"
      } ${styles.door} ${isLeft ? styles.left : styles.right}`}
      style={DOOR_STYLE}
    >
      <div className="absolute inset-x-[26px] bottom-[calc(38%+11px)] top-[26px] rounded-[6px] bg-[#efe0cd]/45" style={PANEL_STYLE} />
      <div className="absolute inset-x-[26px] bottom-[26px] top-[calc(62%+11px)] rounded-[6px] bg-[#efe0cd]/45" style={PANEL_STYLE} />
      <div
        className={`absolute top-1/2 h-[64px] w-[7px] -translate-y-1/2 rounded-full ${
          isLeft ? "right-[10px]" : "left-[10px]"
        }`}
        style={HANDLE_STYLE}
      />
      <div className={`absolute inset-0 rounded-[inherit] bg-[#5c3d26] ${styles.shade}`} />
    </div>
  );
}

/**
 * 상품 칸만 덮는 옷장 문 두 짝. 열릴 때 앞으로 튀어나온 부분은 바깥 6px에서 잘려 제목이나 강아지를 가리지 않는다.
 * 좁은 화면에서는 칸이 길어서, 문을 화면 높이에 맞추고 스크롤을 따라오게 한다.
 */
export function ClosetDoors({ phase }: { phase: DoorPhase }) {
  return (
    <div aria-hidden className="absolute -inset-[6px] z-10 overflow-clip">
      <div
        className={`sticky top-[110px] h-[min(100%,calc(100vh-110px))] p-[6px] lg:static lg:h-full ${styles[phase]}`}
        style={{ animationDuration: `${DOOR_MS[phase]}ms` }}
      >
        <div className={`relative size-full ${styles.stage}`}>
          <Door side="left" />
          <Door side="right" />
        </div>
      </div>
    </div>
  );
}
