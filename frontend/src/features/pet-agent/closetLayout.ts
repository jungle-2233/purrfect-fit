/**
 * 화면 전체가 함께 쓰는 높이. 넓은 화면(lg)에서는 카드 두 줄의 끝이 입력칸 끝과 맞도록 왼쪽 칸 높이로 카드 높이를 정한다.
 * - 116px: 메뉴 76 + 위 여백 16 + 아래 여백 24
 * - 132px: 첫 줄 카드 위(제목, 종류 버튼, 옷 봉) 110 + 두 줄 사이(선반 12, 간격 10) 22
 */
export const WORKSPACE_HEIGHTS =
  "[--card-height:282px] lg:[--column-height:clamp(632px,calc(100vh-116px),696px)] lg:[--card-height:calc((var(--column-height)-132px)/2)]";

/** 카드 아래 선반 두께(px) */
export const SHELF_HEIGHT = 12;

/** 상품 카드와 옷장 선반·옷걸이가 같은 자리에 놓이도록 함께 쓰는 배치 */
export const CARD_AREA = "px-[10px] pt-[28px]";
export const CARD_GRID = "grid gap-x-[18px] gap-y-[10px] sm:grid-cols-2 lg:grid-cols-3";

/**
 * 옷장이 나타날 때 0.3초, 사라질 때 0.2초. 눈에만 보이는 그림이라 클릭은 받지 않는다.
 * will-change로 나뭇결을 미리 그려 둔다. 없으면 처음 열 때 약 0.1초 끊긴다.
 */
export function closetFade(isVisible: boolean) {
  return `pointer-events-none transition-opacity ease-out will-change-[opacity] motion-reduce:transition-none ${
    isVisible ? "opacity-100 duration-300" : "opacity-0 duration-200"
  }`;
}
