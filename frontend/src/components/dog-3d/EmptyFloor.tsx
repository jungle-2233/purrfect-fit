import { VIEW_SCALE, VIEW_SIDE_SCALE } from "./viewScale.js";

const SIZE = 430;
// 3D와 같은 비율로 줄도록 그림 둘레에 빈자리를 둔다.
const BOX_WIDTH = SIZE / VIEW_SIDE_SCALE;
const BOX_HEIGHT = SIZE / VIEW_SCALE;
const VIEW_BOX = `${(SIZE - BOX_WIDTH) / 2} ${(SIZE - BOX_HEIGHT) / 2} ${BOX_WIDTH} ${BOX_HEIGHT}`;
const ARROW = "M362.8 368.4 A211.3 58.6 0 0 0 422.6 337.4 M406.1 335.8 L422.6 337.4 L417.4 351";

/**
 * 3D를 불러오는 동안 보여주는 빈 받침.
 * animated/dog-stage.js가 처음 그리는 받침의 위치와 색을 계산해 옮긴 값이다 (그림 높이 430px 기준).
 * dog-stage.js의 START·PLATE·EYE_LEVEL이나 floor.js를 바꾸면 여기도 다시 맞춰야 한다.
 */
export function EmptyFloor() {
  return (
    <svg viewBox={VIEW_BOX} aria-hidden className="size-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="215" cy="327.4" rx="211.3" ry="58.6" stroke="#cdbfb2" strokeWidth="2.5" />
      <g stroke="#4a2f27" strokeWidth="4">
        <path d={ARROW} />
        <path d={ARROW} transform="matrix(-1 0 0 1 430 0)" />
      </g>
    </svg>
  );
}
