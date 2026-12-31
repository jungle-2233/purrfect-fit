import { fetchSavedId, readCustomDog, saveToServer, writeCustomDog } from "./customDogStore";
import { askAgainMs, type DogLine } from "./dogLine";
import { imagesOf, isFrontMissing } from "./images";
import { toDataUrls } from "./photoData";
import { photoKeyOf } from "./petModel";
import type { DogProfile, PetImage } from "./types";
import { isDataUrl, toOriginals } from "./uploadedPhotos";

/**
 * 사진으로 이 강아지만의 3D를 만든다(tools/dog-model의 dog_maker). 수십 초 걸려서 번호를 먼저 받고, 다 될 때까지 물어본다.
 * 사진을 고르는 동안에도 미리 만들어 둔다(makeCustomDogEarly). 저장할 때 다 되어 있으면 기다리지 않는다.
 * 서버가 꺼져 있거나 만들지 못하면 null로 두고, 화면은 petModel이 고른 비슷한 강아지를 그대로 보여준다.
 * 번호는 customDogStore가 이 브라우저와 서버에 저장한다.
 */

/** old: 만드는 방법이 바뀌기 전에 만든 것만 있다. 그것을 보여주면서 새로 맡긴다 */
type Progress = { status: "waiting" | "working" | "done" | "old" | "failed"; step?: string | null; failureReason?: string | null } & Partial<DogLine>;

/** 만드는 줄이 꽉 찼다. 조금 뒤에 다시 맡기면 된다. */
class BusyError extends Error {}

export const MAKER_URL = "/api/dog-maker";
const DOGS_URL = `${MAKER_URL}/dogs`;
const SEND_AGAIN_MS = 5_000; // 줄이 꽉 찼을 때 다시 맡기기까지. 사진을 통째로 다시 보내는 일이라 거절될 때마다 두 배로 늘린다
const MAX_SEND_AGAIN_MS = 60_000;
const MAX_SENDS = 60; // 약 1시간. 이만큼 맡겨도 자리가 없으면 다음에 화면을 열 때 다시 맡긴다
const ASK_TIMEOUT_MS = 20_000;
const SEND_TIMEOUT_MS = 60_000;
const MAX_MISSES = 15; // 잇따라 이만큼 답을 못 받으면 서버가 꺼진 것으로 본다
const NEXT_PHOTO_MS = 1_500; // 사진을 이어서 고르는 중일 수 있어, 이만큼 더 고르지 않으면 만들기 시작한다
const NEXT_KEY_MS = 1_000; // 몸무게를 적는 중일 수 있어, 이만큼 더 적지 않으면 보낸다
const GIVE_UP_MS = 15 * 60_000; // 이만큼 지나도 줄이나 만드는 단계가 그대로면 서버가 멈춘 것으로 본다. 한 마리는 보통 1분 안에 끝난다

/** dog.bin이 있는 폴더 주소. "/"로 끝난다. */
export const customDogUrlOf = (id: string) => `${DOGS_URL}/${id}/`;

/** 이 사진으로 만들어 둔 3D의 폴더 주소. 이 브라우저에 없으면 서버에 묻는다. 아직 만드는 중일 수도 있다. 없으면 null */
export async function findCustomDogUrl(petId: string, photoKey: string): Promise<string | null> {
  const saved = readCustomDog(petId);
  if (saved?.photoKey === photoKey) return saved.id && customDogUrlOf(saved.id);
  const id = await fetchSavedId(petId, photoKey);
  return id && customDogUrlOf(id);
}

type SendOptions = {
  /** 저장하기 전인 강아지면 사진 화면의 이름표. 서버는 한 화면에서 마지막에 보낸 사진의 강아지만 만들고 그 전 것은 멈춘다 */
  draftId?: string;
  /** 3D를 기다리는 사람이 없으면 true. 서버는 기다리는 사람 것부터 만든다 */
  isEarly?: boolean;
};

/** 사진을 보내고 번호를 받는다. 만들 수 없는 사진이면 null, 서버가 꺼져 있거나 밀려 있으면 오류를 낸다. */
async function send(
  images: PetImage[],
  weightKg: number | null,
  options?: SendOptions,
  signal = AbortSignal.timeout(SEND_TIMEOUT_MS),
): Promise<string | null> {
  const photos = await toDataUrls(toOriginals(images));
  const response = await fetch(DOGS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      images: photos.filter(({ imageUrl }) => isDataUrl(imageUrl)).map(({ angle, imageUrl }) => ({ angle, imageUrl })),
      weightKg,
      ...options,
    }),
    signal,
  });
  if (response.status === 422) return null;
  if (response.status === 503) throw new BusyError("3D를 만들려는 사람이 많아요.");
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

// 고르는 중인 사진으로 하는 일. 사진 화면은 한 번에 하나만 열린다.
let draftId = "";
/** 미리 만들고 있는 강아지. 없거나 저장했으면 null */
let draft: { images: PetImage[]; weightKg: number | null; isEarly: boolean } | null = null;
let earlyTimer: ReturnType<typeof setTimeout> | undefined;
let sending = new AbortController();

function sendDraft(): void {
  if (!draft) return;
  const { images, weightKg, isEarly } = draft;
  sending.abort(); // 아직 가는 중인 것이 늦게 닿으면 새로 적은 몸무게가 지워진다
  sending = new AbortController();
  // https가 아닌 주소에서는 crypto.randomUUID가 없다
  draftId ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const { signal } = sending;
  send(images, weightKg, { draftId, isEarly }, signal).catch((error: unknown) => {
    if (!signal.aborted) console.warn("3D를 미리 만들기 시작하지 못했어요.", error);
  });
}

/**
 * 고르는 사진이 바뀔 때마다 부른다. 바뀌기 전 사진으로 하던 일은 바로 멈추고, 더 고르지 않으면 지금 사진으로 끝까지 미리 만든다.
 * 이미 읽은 사진은 서버가 다시 읽지 않는다.
 */
export function makeCustomDogEarly(images: PetImage[], weightKg: number | null): void {
  clearTimeout(earlyTimer);
  sending.abort();
  sending = new AbortController();
  if (draftId) {
    fetch(`${MAKER_URL}/drafts/${draftId}`, { method: "DELETE", signal: AbortSignal.timeout(ASK_TIMEOUT_MS) }).catch(
      (error: unknown) => console.warn("미리 만들던 3D를 멈추지 못했어요.", error),
    );
  }
  draft = images.length === 0 || isFrontMissing(images) ? null : { images, weightKg, isEarly: true };
  if (draft) earlyTimer = setTimeout(sendDraft, NEXT_PHOTO_MS);
}

/**
 * 고른 사진은 그대로인데 몸무게를 적거나 고쳤을 때 부른다. 저장할 때까지 두지 않고 미리 만드는 강아지에 바로 더한다.
 * 몸무게에 따라 얼굴부터 다시 만드는 강아지가 있어서, 일찍 알려 줄수록 저장한 뒤에 덜 기다린다.
 */
export function addWeightEarly(images: PetImage[], weightKg: number | null): void {
  if (draft?.images !== images || weightKg === null || draft.weightKg === weightKg) return;
  draft.weightKg = weightKg;
  clearTimeout(earlyTimer);
  earlyTimer = setTimeout(sendDraft, NEXT_KEY_MS);
}

/**
 * 등록하기 전이라 petId가 없지만 사진을 확인했을 때, 기다리지 않고 바로 만들게 한다. 번호는 적지 않는다.
 * 같은 사진으로 startCustomDog를 부르면 서버가 새로 시작하지 않고 몸무게만 더해 이어서 만든다. weightKg는 아는 몸무게다.
 */
export function prepareCustomDog(images: PetImage[], weightKg: number | null): void {
  clearTimeout(earlyTimer);
  draft = images.length > 0 ? { images, weightKg, isEarly: false } : null;
  sendDraft();
}

/** 프로필을 저장하자마자 만들기를 맡긴다. 3D를 보는 화면은 열릴 때 이어서 물어본다. 못 맡겼으면 그때 다시 맡긴다. */
export async function startCustomDog(dog: DogProfile): Promise<void> {
  clearTimeout(earlyTimer);
  sending.abort();
  draft = null;
  const images = imagesOf(dog);
  const photoKey = photoKeyOf(images);
  if (images.length === 0 || readCustomDog(dog.petId)?.photoKey === photoKey) return;
  if (await fetchSavedId(dog.petId, photoKey)) return; // 다른 기기에서 만들었다. 3D를 보는 화면이 이어서 쓴다
  try {
    writeCustomDog(dog.petId, { id: await send(images, dog.weightKg), photoKey });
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

const waitToAsk = (ms = askAgainMs(null)) => new Promise((resolve) => setTimeout(resolve, ms));

/** 강아지를 바꿔 끼울 때 빈 화면이 길지 않게 파일을 미리 받아 둔다. */
async function preload(id: string): Promise<void> {
  const response = await fetch(`${customDogUrlOf(id)}dog.bin`, { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`만든 3D를 받지 못했어요. (${response.status})`);
  await response.arrayBuffer();
}

/**
 * 번호만 아는 강아지의 3D 폴더 주소. 개개팅 상대처럼 내 강아지가 아닐 때 쓴다. 새로 만들지는 않는다.
 * 만드는 방법이 바뀌었으면 전에 만든 것을 보여준다. 90일 동안 아무도 안 봐서 지워졌거나 받지 못했으면 null이고, 사진을 보여주면 된다.
 */
export async function openCustomDog(id: string): Promise<string | null> {
  try {
    const status = (await ask(id))?.status;
    if (status !== "done" && status !== "old") return null;
    await preload(id);
    return customDogUrlOf(id);
  } catch (error) {
    console.warn("3D 대신 사진을 보여줘요.", error);
    return null;
  }
}

/**
 * 이 강아지의 3D를 만들고, 볼 수 있게 되면 onReady에 폴더 주소를 넘긴다. 같은 사진으로 만든 것이 있으면 바로 넘긴다.
 * 이 브라우저에 없으면 서버에 저장한 번호를 찾아보고, 거기도 없을 때만 사진을 보낸다. 다 되면 번호를 서버에 저장한다.
 * 만드는 방법이 바뀌어 새로 만들 때는 전에 만든 것을 먼저 넘기고(isOld), 다 되면 새것을 넘긴다.
 * 바로 볼 수 있는 것이 없으면 onWait를 부른다(여러 번 부를 수 있다). 다 만들었거나 더 기다리지 않게 되면 onEnd를 부른다.
 * 줄에서 기다리는 동안에는 물어볼 때마다 onLine에 자리를 알린다. 차례가 되면 null이다. 줄이 꽉 찼으면 간격을 늘려 가며 다시 맡긴다.
 * 돌려주는 함수를 부르면 그만 기다린다. 서버는 계속 만들고, 다음에 화면을 열 때 이어서 물어본다.
 */
export function watchCustomDog(
  dog: DogProfile,
  onReady: (baseUrl: string, isOld: boolean) => void,
  onWait: () => void = () => {},
  onEnd: () => void = () => {},
  onLine: (line: DogLine | null) => void = () => {},
): () => void {
  let isStopped = false;
  const { petId } = dog;
  const photoKey = photoKeyOf(imagesOf(dog));
  let isOldShown = false; // 다시 맡길 때 전에 만든 것을 또 받지 않는다

  async function run() {
    await null; // 화면이 바로 닫히면(개발 모드에서 두 번 켜질 때) 맡기지 않는다
    const saved = readCustomDog(petId);
    let id = saved?.photoKey === photoKey ? saved.id : undefined;
    if (id === null) return; // 이 사진으로는 만들 수 없었다
    let oldId = id && saved?.oldId;

    async function wait() {
      if (isOldShown) return;
      if (!oldId) return onWait();
      try {
        await preload(oldId);
        isOldShown = true;
        if (!isStopped) onReady(customDogUrlOf(oldId), true);
      } catch {
        onWait();
      }
    }

    let isSent = false;
    let isSearched = false;
    const firstId = id;
    let misses = 0;
    let start = Date.now();
    let place = "";
    while (!isStopped && Date.now() - start < GIVE_UP_MS) {
      if (id === undefined) {
        if (!isSearched) {
          isSearched = true;
          const found = await fetchSavedId(petId, photoKey);
          if (isStopped) return;
          if (found && found !== firstId) {
            id = found;
            writeCustomDog(petId, { id, photoKey, oldId, isSaved: true });
            continue;
          }
        }
        if (isSent) return; // 방금 맡긴 것을 서버가 모르면 다시 맡기지 않는다
        isSent = true;
        await wait();
        id = await send(imagesOf(dog), dog.weightKg, { isEarly: isOldShown });
        writeCustomDog(petId, { id, photoKey, oldId });
        if (id === null) return;
      }
      let progress: Progress | null;
      try {
        progress = await ask(id);
        if (progress?.status === "done") await preload(id);
        misses = 0;
      } catch (error) {
        // 만드는 사이에 답이 한두 번 끊기는 일은 흔하다. 잇따라 끊길 때만 그만둔다.
        await wait();
        misses += 1;
        if (misses >= MAX_MISSES) throw error;
        await waitToAsk();
        continue;
      }
      if (progress?.status === "done") {
        void saveToServer(petId, id);
        if (!isStopped) onReady(customDogUrlOf(id), false);
        return;
      }
      if (progress?.status === "old") oldId = id;
      await wait();
      if (progress?.status === "failed") {
        // 강아지가 안 보이는 사진은 다시 해도 같다. 다른 까닭이면 다음에 화면을 열 때 다시 맡긴다.
        if (progress.failureReason === "no_dog" && !oldId) writeCustomDog(petId, { id: null, photoKey });
        return;
      }
      if (progress === null || progress.status === "old") id = undefined;
      else {
        const { status, step, ahead, waitSeconds = 0 } = progress;
        const line = ahead === undefined ? null : { ahead, waitSeconds };
        if (!isStopped) onLine(line);
        // 줄이 줄거나 다음 단계로 넘어가는 동안에는 오래 걸려도 끝까지 기다린다
        const newPlace = `${status}/${step}/${ahead}`;
        if (newPlace !== place) start = Date.now();
        place = newPlace;
        await waitToAsk(askAgainMs(line));
      }
    }
  }

  async function runUntilTaken() {
    let again = SEND_AGAIN_MS;
    for (let sends = 1; !isStopped; sends++) {
      try {
        return await run();
      } catch (error) {
        if (!(error instanceof BusyError) || sends >= MAX_SENDS) throw error;
        await waitToAsk(again);
        again = Math.min(again * 2, MAX_SEND_AGAIN_MS);
      }
    }
  }

  if (imagesOf(dog).length > 0) {
    runUntilTaken()
      .catch((error: unknown) => console.warn("비슷한 강아지를 그대로 보여줘요.", error))
      .then(() => {
        if (!isStopped) onEnd();
      });
  }
  return () => {
    isStopped = true;
  };
}
