/**
 * 화면 전체가 함께 쓰는 높이. 넓은 화면(lg)에서는 카드 두 줄의 끝이 입력칸 끝과 맞도록 왼쪽 칸 높이로 카드 높이를 정한다.
 * - 116px: 메뉴 76 + 위 여백 16 + 아래 여백 24
 * - 132px: 첫 줄 카드 위(제목, 종류 버튼, 여백) 110 + 두 줄 사이 22
 */
export const WORKSPACE_HEIGHTS =
  "[--card-height:282px] lg:[--column-height:clamp(632px,calc(100dvh-116px),840px)] lg:[--card-height:calc((var(--column-height)-132px)/2)]";

/** 추천 상품과 내 옷장의 카드 배치. 아래 여백은 마지막 줄 카드의 그림자 자리다. */
export const CARD_AREA = "px-[10px] pt-[28px] pb-[12px]";
const COLUMNS = "grid grid-cols-2 lg:grid-cols-3";
export const CARD_GRID = `${COLUMNS} gap-x-[10px] gap-y-[14px] sm:gap-x-[18px] sm:gap-y-[22px]`;
/** 조건별 추천 탐색의 카드 배치 */
export const BUCKET_GRID = `${COLUMNS} gap-[10px] sm:gap-[18px]`;

/** 카드 사진 칸. 상품 사진이 대부분 정사각형이라, 좁은 화면에서는 위아래가 잘리지 않게 폭에 맞춰 높인다. */
const NARROW_PHOTO = "max-sm:aspect-square sm:max-lg:aspect-[4/3]";
/** 142px은 글자와 버튼 자리. 넓은 화면에서 카드가 낮아지면 사진만 줄어든다. */
export const CARD_PHOTO = `${NARROW_PHOTO} lg:h-[calc(var(--card-height)-142px)]`;
export const BUCKET_PHOTO = `${NARROW_PHOTO} lg:h-[140px]`;
