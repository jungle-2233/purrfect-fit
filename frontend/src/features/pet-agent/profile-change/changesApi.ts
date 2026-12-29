import { apiRequest } from "@/lib/apiClient";

export type MeasureKind = "neck_cm" | "chest_cm" | "back_cm" | "weight_kg";
type ChangeKind = MeasureKind | "allergy" | "no_allergy" | "weight_loss" | "weight_gain";

/** 보호자가 대화에서 말한 변화 하나. 형식은 docs/data-format/pet.md의 "대화에서 말한 변화"와 같다. */
export type PetChange = {
  changeId: string;
  sessionId: string;
  kind: ChangeKind;
  before: number | null; // 저장하면 바뀌는 프로필의 지금 값
  value: number | null;
  name: string | null;
  quote: string;
  happenedOn: string | null; // YYYY-MM-DD
  createdAt: string;
  isSaved: boolean;
};

export type PetChanges = { changes: PetChange[]; remeasure: MeasureKind[] };
export type SaveResult = { changeId: string; status: "saved" | "failed"; message: string | null };
export type Measurement = { kind: MeasureKind; value: number; quote: string; happenedOn: string };
export type Talk = { petId: string; sessionId: string };

const urlOf = (petId: string) => `/api/pets/${encodeURIComponent(petId)}/changes`;

export function fetchChanges({ petId, sessionId }: Talk) {
  return apiRequest<PetChanges>(`${urlOf(petId)}?${new URLSearchParams({ sessionId })}`);
}

export function addMeasurement({ petId, sessionId }: Talk, measurement: Measurement) {
  return apiRequest<PetChanges>(urlOf(petId), { method: "POST", body: { sessionId, ...measurement } });
}

/** 항목마다 따로 저장된다. 일부가 실패해도 오류를 던지지 않으니 결과를 하나씩 봐야 한다. */
export function saveChanges({ petId, sessionId }: Talk, changes: PetChange[]) {
  return apiRequest<SaveResult[]>(`${urlOf(petId)}/save`, {
    method: "POST",
    body: { sessionId, changes: changes.map(({ changeId, before }) => ({ changeId, before })) },
  });
}

/** releaseAllergy는 보호자가 알레르기 제한 풀기를 직접 확인했을 때만 true로 보낸다. */
export function voidChange({ petId, sessionId }: Talk, changeId: string, releaseAllergy: boolean) {
  return apiRequest<PetChanges>(`${urlOf(petId)}/${encodeURIComponent(changeId)}/void`, {
    method: "POST",
    body: { sessionId, releaseAllergy },
  });
}
