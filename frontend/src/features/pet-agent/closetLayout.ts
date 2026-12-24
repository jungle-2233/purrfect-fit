/** 추천 상품·내 옷장 카드 높이와 카드 아래 선반 두께(px). 여기만 바꾸면 카드와 선반이 함께 맞는다. */
export const CARD_HEIGHT = 282;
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
