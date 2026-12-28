import { parseReviews } from "./reviews";
import type { FrequentPurchase, MyInquiry, MyReview, Purchase } from "./types";

// shortcut: 주문과 아직 이어지지 않아 예시 구매 상품을 돌려준다. 주문 API가 생기면 실제로 받은 상품으로 바꾼다.
export async function fetchPurchases(): Promise<Purchase[]> {
  return [
    { id: "example-1", productId: "c536a528-9a17-445b-8cd7-52ad51c749b4", option: "M", purchasedOn: "2026-12-20" },
    { id: "example-2", productId: "196f2992-c674-406e-88fe-27974e82c5f3", option: "1.3kg", purchasedOn: "2026-12-18" },
    { id: "example-3", productId: "b287d559-7e8a-418d-b88e-e5cb69066b63", option: "단일 상품", purchasedOn: "2026-12-15" },
    { id: "example-4", productId: "a0b5c680-d5bd-4dda-aabe-c6992958610e", option: "20g", purchasedOn: "2026-12-12" },
    { id: "example-5", productId: "310964d8-623b-406e-8e6c-61180748e307", option: "M", purchasedOn: "2026-12-12" },
  ];
}

// shortcut: 주문 기록이 거의 없어 화면 확인용 예시를 함께 보여 준다. 주문 API가 생기면 이 함수와 화면의 "예시" 표시를 지운다.
export async function fetchFrequentExamples(): Promise<FrequentPurchase[]> {
  return [
    { productId: "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf", option: "45g", times: 4, lastOn: "2026-12-18", isExample: true },
    { productId: "a0b5c680-d5bd-4dda-aabe-c6992958610e", option: "20g", times: 3, lastOn: "2026-12-12", isExample: true },
    { productId: "196f2992-c674-406e-88fe-27974e82c5f3", option: "1.3kg", times: 2, lastOn: "2026-12-18", isExample: true },
    { productId: "9a2c2ed3-1763-4c66-8560-1b4aca85c5db", option: "15g×4p", times: 2, lastOn: "2026-12-05", isExample: true },
  ];
}

const EXAMPLE_REVIEWS: MyReview[] = [
  {
    id: "example-4", productId: "a0b5c680-d5bd-4dda-aabe-c6992958610e", option: "20g", purchasedOn: "2026-12-12", writtenOn: "2026-12-22",
    answers: ["잘 먹었어요", "괜찮았어요"], text: "봉지를 뜯자마자 달려왔어요.", isExample: true,
  },
  {
    id: "example-5", productId: "310964d8-623b-406e-8e6c-61180748e307", option: "M", purchasedOn: "2026-12-12", writtenOn: "2026-12-22",
    answers: ["딱 맞았어요", "편해했어요"], text: "하네스 위에 입혀도 끼지 않아요.", isExample: true,
  },
];

const reviewKey = (ownerId: string) => `pawfit-reviews-v1:${ownerId}`;

// shortcut: 후기 API가 없어 이 브라우저에만 저장한다. API가 생기면 아래 두 함수를 바꾸고 예시 후기를 지운다.
export async function fetchMyReviews(ownerId: string): Promise<MyReview[]> {
  return [...parseReviews(localStorage.getItem(reviewKey(ownerId))), ...EXAMPLE_REVIEWS];
}

export async function saveMyReview(ownerId: string, review: MyReview): Promise<void> {
  const saved = parseReviews(localStorage.getItem(reviewKey(ownerId)));
  // 다른 탭에서 이미 쓴 후기가 두 번 저장되지 않게 같은 구매의 후기는 바꿔 넣는다.
  localStorage.setItem(reviewKey(ownerId), JSON.stringify([review, ...saved.filter(({ id }) => id !== review.id)]));
}

// shortcut: 문의 API가 없어 예시 문의를 돌려준다. API가 생기면 이 함수를 바꾸고 화면의 "예시" 표시를 지운다.
export async function fetchMyInquiries(): Promise<MyInquiry[]> {
  return [
    {
      id: "inquiry-1", productId: "310964d8-623b-406e-8e6c-61180748e307", question: "하네스 위에 입혀도 되나요?", askedOn: "2026-12-21",
      answer: "네, 등 가운데에 연결부가 있어서 하네스 위에 입힐 수 있어요.",
    },
    { id: "inquiry-2", productId: "196f2992-c674-406e-88fe-27974e82c5f3", question: "원료에 닭이 들어가나요?", askedOn: "2026-12-23", answer: null },
  ];
}
