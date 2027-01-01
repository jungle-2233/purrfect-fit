import { apiRequest } from "@/lib/apiClient";

/** 사진으로 만든 3D의 번호. 이 브라우저에 두고, 다 만들어지면 서버의 pet_models에도 둔다. */
export type CustomDog = {
  /** 만드는 서버가 준 번호. 만들 수 없는 사진이면 null */
  id: string | null;
  /** 어느 사진으로 만들었는지 알아보는 짧은 값 */
  photoKey: string;
  /** id가 null이면 만들 수 없는 까닭. petModelText.ts의 failureText가 말로 바꾼다 */
  failureReason?: string;
  /** 만드는 방법이 바뀌기 전에 같은 사진으로 만든 것의 번호. 새것이 다 될 때까지 보여준다 */
  oldId?: string;
  /** id를 서버에도 저장했는지. 서버에 저장하기 전에 만든 것에는 없어서, 다음에 볼 때 저장한다 */
  isSaved?: boolean;
};

const TIMEOUT_MS = 5_000; // 답이 없으면 없는 것으로 보고 새로 만든다
const storageKey = (petId: string) => `custom-dog:${petId}`;
const urlOf = (petId: string) => `/api/pets/${petId}/custom-model`;

export function readCustomDog(petId: string): CustomDog | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey(petId)) ?? "null") as CustomDog | null;
  } catch {
    return null; // 깨진 값은 없는 것으로 본다
  }
}

export function writeCustomDog(petId: string, dog: CustomDog): void {
  try {
    localStorage.setItem(storageKey(petId), JSON.stringify(dog));
  } catch (error) {
    console.error("만든 3D의 번호를 저장하지 못했어요.", error);
  }
}

/** 다른 기기에서 이 사진으로 만들어 서버에 저장한 3D의 번호. 없거나 묻지 못했으면 null */
export async function fetchSavedId(petId: string, photoKey: string): Promise<string | null> {
  try {
    const saved = await apiRequest<{ customModelId: string | null; photoKey: string | null }>(urlOf(petId), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return saved.photoKey === photoKey ? saved.customModelId : null;
  } catch (error) {
    console.warn("저장한 3D의 번호를 묻지 못했어요.", error);
    return null;
  }
}

/** 다 만든 3D의 번호를 서버에 저장한다. 다 되기 전에는 부르지 않아, 그동안 상대에게는 전에 만든 것이 보인다. */
export async function saveToServer(petId: string, id: string): Promise<void> {
  const dog = readCustomDog(petId);
  if (dog?.id !== id || dog.isSaved) return;
  try {
    await apiRequest(urlOf(petId), { method: "PUT", body: { customModelId: id, photoKey: dog.photoKey } });
    if (readCustomDog(petId)?.id === id) writeCustomDog(petId, { ...dog, isSaved: true });
  } catch (error) {
    console.warn("3D의 번호를 서버에 저장하지 못했어요. 다음에 볼 때 다시 저장해요.", error);
  }
}
