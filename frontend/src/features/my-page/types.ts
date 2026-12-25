export type Purchase = { id: string; productId: string; option: string; purchasedOn: string };

/** id는 구매 id와 같다. 산 상품 하나에 후기 하나만 쓴다. */
export type MyReview = Purchase & { writtenOn: string; answers: string[]; text: string; isExample?: boolean };

export type MyInquiry = { id: string; productId: string; question: string; askedOn: string; answer: string | null };

/** 맞춤 기준 카드 하나. action이 있으면 아직 모르는 정보가 있다는 뜻이다. */
export type Standard = {
  title: string;
  state: string;
  value: string;
  description: string;
  action?: { label: string; href: string };
};
