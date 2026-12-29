/** 산 상품 하나. id는 주문한 상품 번호(orderItemId)다. reviewId가 있으면 이미 후기를 썼다. */
export type Purchase = {
  id: string;
  productId: string;
  name: string; // 주문할 때의 상품 이름
  option: string;
  imageUrl: string; // 상품 사진
  purchasedOn: string;
  status: string; // 배송 상태. delivered여야 후기를 쓸 수 있다
  reviewId: string | null;
  questions: string[]; // 후기에서 물을 속성 이름. 예: ["size", "comfort"]
};

/** 서버에 저장된 내 후기. answers는 속성 이름과 답 코드다. 예: { size: "just_right" } */
export type SavedReview = {
  id: string;
  productId: string;
  orderItemId: string | null;
  writtenOn: string;
  answers: Record<string, string>;
  rating: number | null;
  text: string;
  imageUrls: string[];
  imageIds: string[]; // imageUrls와 같은 순서의 사진 번호. 사진을 지울 때 쓴다
};

/** 화면에 보여 줄 내 후기. answers는 화면 문구이고, answerCodes와 questions는 고칠 때 쓴다. */
export type MyReview = {
  id: string;
  productId: string;
  name: string;
  option: string;
  imageUrl: string; // 상품 사진. 후기에 올린 사진은 imageUrls다
  writtenOn: string;
  answers: string[];
  answerCodes: Record<string, string>;
  questions: string[];
  rating: number | null;
  text: string;
  imageUrls: string[];
  imageIds: string[];
};

/** 후기 모음에 보여 줄 상태. login은 로그인해야 볼 수 있다는 뜻이다. */
export type ReviewState =
  | { status: "loading" | "failed" | "login" }
  | { status: "ready"; purchases: Purchase[]; reviews: SavedReview[] };

/** 주문한 상품 하나. id는 주문한 상품 번호(orderItemId)다. reviewId가 있으면 이미 후기를 썼다. */
export type OrderedItem = {
  id: string;
  productId: string;
  optionId: string;
  name: string; // 주문할 때의 상품 이름
  option: string;
  quantity: number;
  unitPrice: number;
  status: string; // 배송 상태: new, preparing, shipping, delivered
  imageUrl: string;
  reviewId: string | null;
  isSoldOut: boolean; // 산 옵션을 지금 다시 살 수 없다
};

/** 서버에 저장된 내 주문 한 번. orderCode는 화면에 보여 주는 짧은 번호다. */
export type MyOrder = { orderId: string; orderCode: string; createdAt: string; shipping: number; total: number; items: OrderedItem[] };

/** 주문 · 배송에 보여 줄 상태. hasMore면 이어서 받을 주문이 있다. */
export type OrdersState =
  | { status: "loading" | "failed" | "login" }
  | { status: "ready"; orders: MyOrder[]; hasMore: boolean };

/** 두 번 이상 주문한 상품. option은 마지막에 산 옵션이다. */
export type FrequentPurchase = Pick<OrderedItem, "productId" | "optionId" | "option" | "name" | "imageUrl"> & {
  times: number;
  lastOn: string;
};

export type MyInquiry = { id: string; productId: string; question: string; askedOn: string; answer: string | null };

/** 맞춤 기준 카드 하나. action이 있으면 아직 모르는 정보가 있다는 뜻이다. */
export type Standard = {
  title: string;
  state: string;
  value: string;
  description: string;
  action?: { label: string; href: string };
};
