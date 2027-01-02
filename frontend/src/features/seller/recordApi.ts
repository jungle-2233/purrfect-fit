import type { VisitRecord } from "@/entities/visit-record/types";
import { ApiError, apiRequest } from "@/lib/apiClient";
import { dataUrlToBlob } from "@/lib/photo";

export interface RecordDraft {
  /** 줄인 사진의 data URL */
  photos: string[];
  checks: string[];
  memo: string;
  specialNote: string;
}

const recordPath = (reservationId: string) => `/api/seller/reservations/${reservationId}/record`;

/** canWrite는 완료한 지 3일 안이고 아직 기록이 없으면 참이다. */
export function fetchSellerRecord(reservationId: string): Promise<{ record: VisitRecord | null; canWrite: boolean }> {
  return apiRequest(recordPath(reservationId), { cache: "no-store" });
}

/** 기록을 보낸다. 답을 못 받고 다시 보낸 것이면 이미 저장된 기록으로 끝낸다. */
export async function sendRecord(reservationId: string, { photos, checks, memo, specialNote }: RecordDraft): Promise<void> {
  const body = new FormData();
  for (const check of checks) body.append("checks", check);
  body.append("memo", memo);
  body.append("specialNote", specialNote);
  for (const photo of photos) body.append("files", dataUrlToBlob(photo), "photo.jpg");
  try {
    await apiRequest(recordPath(reservationId), { method: "POST", body });
  } catch (error) {
    const isConflict = error instanceof ApiError && error.status === 409;
    if (!isConflict || !(await fetchSellerRecord(reservationId)).record) throw error;
  }
}

/** 메모만 보내 다듬은 글을 받는다. 저장하지 않는다. */
export async function polishMemo(reservationId: string, memo: string): Promise<string> {
  return (await apiRequest<{ memo: string }>(`${recordPath(reservationId)}/polish`, { method: "POST", body: { memo } })).memo;
}
