/** 이용을 마친 예약에 가게가 남긴 기록. 사진 주소는 15분 동안만 열린다. */
export interface VisitRecord {
  recordId: string;
  reservationId: string;
  serviceType: "grooming" | "hotel";
  checks: string[];
  memo: string | null;
  specialNote: string | null;
  imageUrls: string[];
}

export const RECORD_TITLES = { grooming: "오늘의 미용 기록", hotel: "숙박 기록" };

/** 체크 항목. 값은 백엔드 visit_records/service.py의 CHECKS와 같다. */
export const RECORD_CHECKS: Record<VisitRecord["serviceType"], Record<string, string>> = {
  grooming: { bath: "목욕", haircut: "털 미용", nails: "발톱", ears: "귀 청소", paws: "발바닥 털", comfortable: "편안하게 잘 있었어요" },
  hotel: { ate_well: "밥을 잘 먹었어요", walked: "산책했어요", pooped: "배변했어요", slept_well: "잘 잤어요", played: "잘 놀았어요" },
};
