import { useId, type ReactNode } from "react";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "./viewScale.js";

const SIZE = 430;
// 3D와 같은 비율로 줄도록 그림 둘레에 빈자리를 둔다.
const BOX_WIDTH = SIZE / VIEW_SIDE_SCALE;
const BOX_HEIGHT = SIZE / VIEW_SCALE;
const VIEW_BOX = `${(SIZE - BOX_WIDTH) / 2} ${(SIZE - BOX_HEIGHT) / 2} ${BOX_WIDTH} ${BOX_HEIGHT}`;

/**
 * 3D를 불러오는 동안 보여주는 빈 받침대.
 * animated/dog-stage.js가 처음 그리는 받침대의 위치와 색을 재서 옮긴 값이다 (그림 높이 430px 기준).
 * dog-stage.js의 START·PLATE·EYE_LEVEL이나 floor.js를 바꾸면 여기도 다시 맞춰야 한다.
 * children: 받침 위에 겹쳐 그릴 SVG 그림. 칸 크기가 달라도 받침과 함께 줄어든다.
 */
export function EmptyFloor({ children }: { children?: ReactNode }) {
  const sideId = useId();

  return (
    <svg viewBox={VIEW_BOX} aria-hidden className="size-full">
      <linearGradient id={sideId}>
        <stop offset="0" stopColor="#c3baac" />
        <stop offset="0.05" stopColor="#c9bfb1" />
        <stop offset="0.25" stopColor="#d0c6b8" />
        <stop offset="0.5" stopColor="#d2c8ba" />
        <stop offset="0.75" stopColor="#cfc5b8" />
        <stop offset="0.95" stopColor="#c8bfb1" />
        <stop offset="1" stopColor="#c2b8ab" />
      </linearGradient>
      <path
        d="M5.7 332.2 L6.3 344.2 A208.7 77.7 0 0 0 423.7 344.2 L424.3 332.2 Z"
        fill={`url(#${sideId})`}
      />
      <ellipse cx="215" cy="332.2" rx="209.3" ry="76" fill="#d9cfc1" />
      <ellipse cx="215" cy="330.2" rx="208.8" ry="75.5" fill="#e5dbcd" />
      <ellipse cx="215" cy="328.2" rx="208" ry="74.9" fill="#f3eadc" />
      <ellipse cx="215" cy="326.4" rx="204" ry="73.2" fill="#f1e8da" />
      {children}
    </svg>
  );
}
