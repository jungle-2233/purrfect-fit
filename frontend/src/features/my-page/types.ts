export type MyReview = { id: string; productName: string; info: string; reaction: string };

export type MyInquiry = { id: string; question: string; productName: string; isAnswered: boolean };

/** 맞춤 기준 카드 하나. action이 있으면 아직 모르는 정보가 있다는 뜻이다. */
export type Standard = {
  title: string;
  state: string;
  value: string;
  description: string;
  action?: { label: string; href: string };
};
