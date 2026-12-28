/**
 * 화면 전체가 함께 쓰는 높이. 넓은 화면(lg)에서는 카드 두 줄의 끝이 입력칸 끝과 맞도록 왼쪽 칸 높이로 카드 높이를 정한다.
 * - 116px: 메뉴 76 + 위 여백 16 + 아래 여백 24
 * - 132px: 첫 줄 카드 위(제목, 종류 버튼, 여백) 110 + 두 줄 사이 22
 */
export const WORKSPACE_HEIGHTS =
  "[--card-height:282px] lg:[--column-height:clamp(632px,calc(100dvh-116px),840px)] lg:[--card-height:calc((var(--column-height)-132px)/2)]";

/** 추천 상품과 내 옷장의 카드 배치. 아래 여백은 마지막 줄 카드의 그림자 자리다. */
export const CARD_AREA = "px-[10px] pt-[28px] pb-[12px]";
export const CARD_GRID = "grid gap-x-[18px] gap-y-[22px] sm:grid-cols-2 lg:grid-cols-3";
