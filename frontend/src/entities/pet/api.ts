import { ApiError, apiRequest } from "@/lib/apiClient";
import { changesOf } from "./changes";
import { imageUrlOf } from "./images";
import type { DogProfile, DogProfileInput, PetImage } from "./types";

type PetResponse = Omit<DogProfile, "photoUrl" | "images">;

/** 프로필을 저장하면 헤더 사진처럼 이미 떠 있는 화면에도 알린다. */
export const DOG_PROFILE_CHANGE = "dog-profile-change";

// shortcut: S3가 없어 사진은 이 브라우저에만 저장한다. 사진 API가 생기면 서버가 준 imageUrl로 바꾼다.
const photoKey = (petId: string) => `dog-photos:${petId}`;
const NEW_PHOTO_KEY = photoKey("new");

/** 사진 값이 깨져 있으면 사진 없이 돌려준다. 사진 때문에 프로필까지 못 열면 안 된다. */
function readPhotos(petId: string): PetImage[] {
  try {
    return JSON.parse(localStorage.getItem(photoKey(petId)) ?? "[]") as PetImage[];
  } catch (error) {
    console.error("저장된 사진을 읽지 못했어요.", error);
    return [];
  }
}

function toProfile(pet: PetResponse): DogProfile {
  const images = readPhotos(pet.petId);
  return { ...pet, images, photoUrl: imageUrlOf(images, "front") };
}

/** 먼저 등록한 강아지 한 마리. 없으면 null이고, 로그인하지 않았으면 isLoginRequired인 오류를 던진다. */
export async function fetchDogProfile(): Promise<DogProfile | null> {
  // shortcut: 1주차는 한 마리만 다룬다. 여러 마리로 늘릴 때 petId를 받는다.
  const [pet] = await apiRequest<PetResponse[]>("/api/pets");
  return pet ? toProfile(pet) : null;
}

/**
 * 저장하기 직전의 강아지를 읽는다. 물을 문구가 있으면 묻고, 묻는 동안 바뀌었을 수 있어 다시 읽는다.
 * 문구가 달라졌으면 다시 묻는다. 보호자가 취소하면 null이다.
 */
export async function fetchConfirmed(
  questionOf: (latest: DogProfile | null) => string | null,
  ask: (question: string) => Promise<boolean>,
): Promise<{ latest: DogProfile | null } | null> {
  let answered: string | null = null;
  while (true) {
    const latest = await fetchDogProfile();
    const question = questionOf(latest);
    if (question === null || question === answered) return { latest };
    if (!(await ask(question))) return null;
    answered = question;
  }
}

export function isLoginRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/** 사진이 커서 브라우저 저장 공간이 모자란 실패인지 */
export function isStorageFull(error: unknown): boolean {
  return error instanceof DOMException && ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"].includes(error.name);
}

/**
 * saved가 없으면 새로 등록하고, 있으면 고친 칸만 보낸다. 서버에 저장된 결과를 돌려준다.
 * saved는 화면을 열 때의 값, latest는 저장하기 직전에 다시 읽은 값이다.
 */
export async function saveDogProfile(
  next: DogProfileInput,
  saved: DogProfile | null,
  latest: DogProfile | null = saved,
): Promise<DogProfile> {
  const photos = JSON.stringify(next.images);
  // 저장 공간이 모자라면 서버에 저장하기 전에 멈춘다. 등록한 뒤에 멈추면 다시 누를 때 두 마리가 된다.
  localStorage.setItem(saved ? photoKey(saved.petId) : NEW_PHOTO_KEY, photos);
  let pet: PetResponse;
  try {
    pet = saved
      ? await apiRequest<PetResponse>(`/api/pets/${saved.petId}`, { method: "PATCH", body: changesOf(next, saved, latest ?? saved) })
      : await apiRequest<PetResponse>("/api/pets", { method: "POST", body: toBody(next) });
  } finally {
    if (!saved) localStorage.removeItem(NEW_PHOTO_KEY);
  }
  if (!saved) localStorage.setItem(photoKey(pet.petId), photos);
  window.dispatchEvent(new Event(DOG_PROFILE_CHANGE));
  return toProfile(pet);
}

/** 사진은 아직 서버가 받지 않는다. */
function toBody({ images: _images, photoUrl: _photoUrl, ...body }: DogProfileInput) {
  void _images;
  void _photoUrl;
  return body;
}
