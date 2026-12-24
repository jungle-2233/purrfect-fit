import type { MyInquiry, MyReview } from "./types";

// shortcut: 백엔드가 없어 예시 후기와 문의를 돌려준다. API가 생기면 아래 두 함수를 바꾸고
// ActivityCards의 "예시" 표시를 지워야 한다.
export async function fetchMyReviews(): Promise<MyReview[]> {
  return [
    { id: "review-1", productName: "더리얼 필렛 연어 20g", info: "2026.12.22 · 간식", reaction: "잘 먹음" },
    { id: "review-2", productName: "하네스 겸용 패딩 조끼 M", info: "2026.12.22 · 옷", reaction: "딱 맞음" },
  ];
}

export async function fetchMyInquiries(): Promise<MyInquiry[]> {
  return [
    { id: "inquiry-1", question: "하네스 위에 입혀도 되나요?", productName: "하네스 겸용 패딩 조끼", isAnswered: true },
    { id: "inquiry-2", question: "원료에 닭이 들어가나요?", productName: "와이즈테일 오븐베이크 1.3kg", isAnswered: false },
  ];
}
