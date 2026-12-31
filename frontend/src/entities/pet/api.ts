import { ApiError, apiRequest } from "@/lib/apiClient";
import { dataUrlToBlob } from "@/lib/photo";
import { changesOf } from "./changes";
import { imageUrlOf, PET_IMAGE_ANGLES } from "./images";
import type { DogProfile, DogProfileInput, PetImage, PetImageAngle } from "./types";
import { isDataUrl, rememberUploaded } from "./uploadedPhotos";

type PetResponse = Omit<DogProfile, "photoUrl">;

/** 프로필을 저장하면 헤더 사진처럼 이미 떠 있는 화면에도 알린다. */
export const DOG_PROFILE_CHANGE = "dog-profile-change";

/** 사진을 브라우저에 저장하던 때의 이름. 시험용이라 옮기지 않고 지운다. */
const OLD_PHOTO_PREFIX = "dog-photos:";

export function removeOldPhotos(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
    for (const key of keys) if (key?.startsWith(OLD_PHOTO_PREFIX)) localStorage.removeItem(key);
  } catch (error) {
    console.error("옛 사진을 지우지 못했어요.", error);
  }
}

/**
 * 프로필은 저장됐는데 사진 일부를 저장하지 못했다. message는 보호자에게 그대로 보여 준다.
 * refusal은 서버가 지울 수 없다고 답한 까닭이다. 다시 눌러도 지워지지 않아 그 사진은 칸에 되돌린다.
 */
export class PhotoSaveError extends Error {
  /** 서버에 저장된 결과 */
  readonly profile: DogProfile;
  readonly angles: PetImageAngle[];
  /** 사진 칸에 보여 줄 사진. 실패한 방향은 보호자가 고른 그대로라 다시 저장하면 그 사진만 보낸다. */
  readonly images: PetImage[];

  constructor(profile: DogProfile, angles: PetImageAngle[], wanted: PetImage[], refusal: string | null = null) {
    const labels = PET_IMAGE_ANGLES.filter(({ angle }) => angles.includes(angle)).map(({ label }) => label);
    const retry = labels.length > 0
      ? `프로필은 저장했는데 ${labels.join(", ")} 사진은 저장하지 못했어요. 한 번 더 누르면 그 사진만 다시 보내요.`
      : "프로필은 저장했어요.";
    super(refusal ? `${retry} ${refusal}` : retry);
    this.name = "PhotoSaveError";
    this.profile = profile;
    this.angles = angles;
    const isFailed = ({ angle }: PetImage) => angles.includes(angle);
    this.images = [...profile.images.filter((image) => !isFailed(image)), ...wanted.filter(isFailed)];
  }
}

const toProfile = (pet: PetResponse): DogProfile => ({ ...pet, photoUrl: imageUrlOf(pet.images, "front") });

export async function fetchDogProfiles(signal?: AbortSignal): Promise<DogProfile[]> {
  const pets = await apiRequest<PetResponse[]>("/api/pets", { signal });
  return pets.map(toProfile);
}

/** 먼저 등록한 강아지 한 마리. 없으면 null이고, 로그인하지 않았으면 isLoginRequired인 오류를 던진다. */
export async function fetchDogProfile(): Promise<DogProfile | null> {
  const [pet] = await fetchDogProfiles();
  return pet ?? null;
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

async function uploadPhoto(petId: string, { angle, imageUrl }: PetImage): Promise<PetImage[]> {
  const body = new FormData();
  body.append("file", dataUrlToBlob(imageUrl), "photo.jpg");
  const { images } = await apiRequest<PetResponse>(`/api/pets/${petId}/images/${angle}`, { method: "PUT", body });
  const savedUrl = imageUrlOf(images, angle);
  if (savedUrl) rememberUploaded(savedUrl, imageUrl);
  return images;
}

async function deletePhoto(petId: string, angle: PetImageAngle): Promise<void> {
  try {
    await apiRequest(`/api/pets/${petId}/images/${angle}`, { method: "DELETE" });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error; // 다른 곳에서 먼저 지웠다
  }
}

/**
 * 새로 고른 사진만 올리고, 화면을 연 뒤 지운 방향만 지운다. 하나가 실패해도 나머지는 계속한다.
 * 마지막 사진은 지울 수 없는 때가 있어, 새 사진을 먼저 올린다.
 */
async function savePhotos(pet: PetResponse, next: PetImage[], saved: PetImage[]) {
  const failed: PetImageAngle[] = [];
  let refusal: string | null = null;
  let { images } = pet;
  async function attempt(angle: PetImageAngle, work: () => Promise<PetImage[]>) {
    try {
      images = await work();
    } catch (error) {
      console.error("사진을 저장하지 못했어요.", error);
      if (error instanceof ApiError && error.status === 409) refusal = error.message;
      else failed.push(angle);
    }
  }
  for (const image of next.filter(({ imageUrl }) => isDataUrl(imageUrl))) {
    await attempt(image.angle, () => uploadPhoto(pet.petId, image));
  }
  for (const { angle } of saved.filter((image) => imageUrlOf(next, image.angle) === null)) {
    await attempt(angle, async () => {
      await deletePhoto(pet.petId, angle);
      return images.filter((image) => image.angle !== angle);
    });
  }
  return { images, failed, refusal };
}

/**
 * saved가 없으면 새로 등록하고, 있으면 고친 칸만 보낸다. 서버에 저장된 결과를 돌려준다.
 * saved는 화면을 열 때의 값, latest는 저장하기 직전에 다시 읽은 값이다.
 * 프로필만 저장되고 사진이 실패하면 PhotoSaveError를 던진다. 다시 저장할 때 그 안의 profile을 saved로 넘긴다.
 */
export async function saveDogProfile(
  next: DogProfileInput,
  saved: DogProfile | null,
  latest: DogProfile | null = saved,
): Promise<DogProfile> {
  const pet = saved
    ? await apiRequest<PetResponse>(`/api/pets/${saved.petId}`, { method: "PATCH", body: changesOf(next, saved, latest ?? saved) })
    : await apiRequest<PetResponse>("/api/pets", { method: "POST", body: toBody(next) });
  const { images, failed, refusal } = await savePhotos(pet, next.images, saved?.images ?? []);
  const profile = toProfile({ ...pet, images });
  window.dispatchEvent(new Event(DOG_PROFILE_CHANGE));
  if (failed.length > 0 || refusal) throw new PhotoSaveError(profile, failed, next.images, refusal);
  return profile;
}

/** 사진은 한 장씩 따로 보낸다. */
function toBody({ images: _images, photoUrl: _photoUrl, ...body }: DogProfileInput) {
  void _images;
  void _photoUrl;
  return body;
}
