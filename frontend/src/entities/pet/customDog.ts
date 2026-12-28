import { imagesOf } from "./images";
import { toDataUrls } from "./photoData";
import { photoKeyOf } from "./petModel";
import type { DogProfile, PetImage } from "./types";
import { isDataUrl, toOriginals } from "./uploadedPhotos";

/**
 * 사진으로 이 강아지만의 3D를 만든다(tools/dog-model의 dog_maker). 1~2분 걸려서 번호를 먼저 받고, 다 될 때까지 물어본다.
 * 서버가 꺼져 있거나 만들지 못하면 null로 두고, 화면은 petModel이 고른 비슷한 강아지를 그대로 보여준다.
 */
type CustomDog = {
  /** 만드는 서버가 준 번호. 만들 수 없는 사진이면 null */
  id: string | null;
  /** 어느 사진으로 만들었는지 알아보는 짧은 값 */
  photoKey: string;
};

type Progress = { status: "waiting" | "working" | "done" | "failed"; failureReason?: string | null };

const MAKER_URL = "/api/dog-maker";
const DOGS_URL = `${MAKER_URL}/dogs`;
const ASK_EVERY_MS = 1_000;
const ASK_TIMEOUT_MS = 20_000;
const SEND_TIMEOUT_MS = 60_000;
const MAX_MISSES = 15; // 잇따라 이만큼 답을 못 받으면 서버가 꺼진 것으로 본다
const GIVE_UP_MS = 15 * 60_000; // 앞에 다른 강아지가 밀려 있어도 이보다 오래 기다리지 않는다
// shortcut: 만든 3D의 번호를 이 브라우저에만 저장한다. pet_models에 저장하게 되면 이 파일만 바꾼다.
const storageKey = (petId: string) => `custom-dog:${petId}`;

/** dog.bin이 있는 폴더 주소. "/"로 끝난다. */
export const customDogUrlOf = (id: string) => `${DOGS_URL}/${id}/`;

function read(petId: string): CustomDog | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey(petId)) ?? "null") as CustomDog | null;
  } catch {
    return null; // 깨진 값은 없는 것으로 본다
  }
}

/** 이 사진으로 만들어 둔 3D의 폴더 주소. 아직 만드는 중일 수도 있다. 없으면 null */
export function savedCustomDogUrl(petId: string, photoKey: string): string | null {
  const saved = read(petId);
  return saved?.id && saved.photoKey === photoKey ? customDogUrlOf(saved.id) : null;
}

/** 이 사진으로 만들어 둔 3D가 적혀 있는지. 아직 만드는 중일 수도 있다. */
export const hasCustomDog = (petId: string, photoKey: string) => savedCustomDogUrl(petId, photoKey) !== null;

function write(petId: string, dog: CustomDog) {
  try {
    localStorage.setItem(storageKey(petId), JSON.stringify(dog));
  } catch (error) {
    console.error("만든 3D의 번호를 저장하지 못했어요.", error);
  }
}

/** 사진을 보내고 번호를 받는다. 만들 수 없는 사진이면 null, 서버가 꺼져 있거나 밀려 있으면 오류를 낸다. */
async function send(images: PetImage[], weightKg: number | null): Promise<string | null> {
  const photos = await toDataUrls(toOriginals(images));
  const response = await fetch(DOGS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      images: photos.filter(({ imageUrl }) => isDataUrl(imageUrl)).map(({ angle, imageUrl }) => ({ angle, imageUrl })),
      weightKg,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (response.status === 422) return null;
  if (!response.ok) throw new Error(`3D 만들기를 맡기지 못했어요. (${response.status})`);
  return ((await response.json()) as { id: string }).id;
}

/** 사진을 고를 때마다 보내 서버가 미리 읽게 한다. 다 고르고 만들기 시작하면 읽는 시간이 빠진다. 답은 쓰지 않는다. */
export function readPhotoEarly(image: PetImage): void {
  fetch(`${MAKER_URL}/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ angle: image.angle, imageUrl: image.imageUrl }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  }).catch((error: unknown) => console.warn("사진을 미리 읽지 못했어요.", error));
}

/**
 * 등록하기 전이라 petId가 없을 때 미리 만들기 시작한다. 번호는 적지 않는다.
 * 같은 사진으로 startCustomDog를 부르면 서버가 새로 시작하지 않고 몸무게만 더해 이어서 만든다.
 */
export function prepareCustomDog(images: PetImage[]): void {
  if (images.length === 0) return;
  send(images, null).catch((error: unknown) => console.warn("3D를 미리 만들기 시작하지 못했어요.", error));
}

/** 프로필을 저장하자마자 만들기를 맡긴다. 3D를 보는 화면은 열릴 때 이어서 물어본다. 못 맡겼으면 그때 다시 맡긴다. */
export async function startCustomDog(dog: DogProfile): Promise<void> {
  const images = imagesOf(dog);
  const photoKey = photoKeyOf(images);
  if (images.length === 0 || read(dog.petId)?.photoKey === photoKey) return;
  try {
    write(dog.petId, { id: await send(images, dog.weightKg), photoKey });
  } catch (error) {
    console.warn("3D 만들기를 맡기지 못했어요.", error);
  }
}

/** 어디까지 만들었는지 묻는다. 서버가 그 번호를 모르면(오래돼 지웠으면) null */
async function ask(id: string): Promise<Progress | null> {
  const response = await fetch(`${DOGS_URL}/${id}`, { cache: "no-store", signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`3D를 어디까지 만들었는지 묻지 못했어요. (${response.status})`);
  return (await response.json()) as Progress;
}

const waitToAsk = () => new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));

/** 강아지를 바꿔 끼울 때 빈 화면이 길지 않게 파일을 미리 받아 둔다. */
async function preload(id: string): Promise<void> {
  const response = await fetch(`${customDogUrlOf(id)}dog.bin`, { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`만든 3D를 받지 못했어요. (${response.status})`);
  await response.arrayBuffer();
}

/**
 * 이 강아지의 3D를 만들고, 볼 수 있게 되면 onReady에 폴더 주소를 넘긴다. 같은 사진으로 만든 것이 있으면 바로 넘긴다.
 * 바로 볼 수 없으면 onWait를 부른다(여러 번 부를 수 있다).
 * 돌려주는 함수를 부르면 그만 기다린다. 서버는 계속 만들고, 다음에 화면을 열 때 이어서 물어본다.
 */
export function watchCustomDog(dog: DogProfile, onReady: (baseUrl: string) => void, onWait: () => void = () => {}): () => void {
  let isStopped = false;
  const { petId } = dog;
  const photoKey = photoKeyOf(imagesOf(dog));

  async function run() {
    await null; // 화면이 바로 닫히면(개발 모드에서 두 번 켜질 때) 맡기지 않는다
    const saved = read(petId);
    let id = saved?.photoKey === photoKey ? saved.id : undefined;
    if (id === null) return; // 이 사진으로는 만들 수 없었다
    let isSent = false;
    let misses = 0;
    const start = Date.now();
    while (!isStopped && Date.now() - start < GIVE_UP_MS) {
      if (id === undefined) {
        if (isSent) return; // 방금 맡긴 것을 서버가 모르면 다시 맡기지 않는다
        isSent = true;
        onWait();
        id = await send(imagesOf(dog), dog.weightKg);
        write(petId, { id, photoKey });
        if (id === null) return;
      }
      let progress: Progress | null;
      try {
        progress = await ask(id);
        if (progress?.status === "done") await preload(id);
        misses = 0;
      } catch (error) {
        // 만드는 1~2분 사이에 답이 한두 번 끊기는 일은 흔하다. 잇따라 끊길 때만 그만둔다.
        onWait();
        misses += 1;
        if (misses >= MAX_MISSES) throw error;
        await waitToAsk();
        continue;
      }
      if (progress?.status === "done") {
        if (!isStopped) onReady(customDogUrlOf(id));
        return;
      }
      onWait();
      if (progress?.status === "failed") {
        // 강아지가 안 보이는 사진은 다시 해도 같다. 다른 까닭이면 다음에 화면을 열 때 다시 맡긴다.
        if (progress.failureReason === "no_dog") write(petId, { id: null, photoKey });
        return;
      }
      if (progress === null) id = undefined;
      else await waitToAsk();
    }
  }

  if (imagesOf(dog).length > 0) {
    run().catch((error: unknown) => console.warn("비슷한 강아지를 그대로 보여줘요.", error));
  }
  return () => {
    isStopped = true;
  };
}
