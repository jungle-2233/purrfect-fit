/** 펫 에이전트의 추천에서 상품 상세로 들어올 때 주소에 붙는 정보 */
export type Recommendation = { petId: string; sizeId?: string; needsCheck?: boolean; checkAction?: string };
