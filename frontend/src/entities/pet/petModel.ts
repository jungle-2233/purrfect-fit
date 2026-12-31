import { fetchOrBusy, untilTaken } from "./busy";
import { COAT_MODELS, isCoatLength, isDogKind, type CoatLength, type DogKind } from "./coatModels";
import type { DogLook } from "./dogLook";
import { imagesOf } from "./images";
import { toDataUrls } from "./photoData";
import type { DogProfile, PetImage } from "./types";
import { isDataUrl, photoPathOf, toOriginals } from "./uploadedPhotos";

/** 사진에서 읽은 특징과 고른 결과. pet_models.look에 그대로 들어갈 값이다. */
export type PetLook = DogLook & {
  kind: DogKind;
  /** 털 길이와 그것을 고른 쪽 */
  coat: { length: CoatLength; pickedBy: "ai" | "user" };
  /** 정확한 견종이 아니라 비슷한 3D이면 true */
  isSimilar: boolean;
};

/** 강아지 한 마리의 3D 정보. 이름과 뜻은 백엔드 pet_models 표와 같다. */
export type PetModel = {
  /** 다시 만드는 동안과 실패했을 때는 이전 값이 남아 있다. */
  baseModel: string | null;
  look: PetLook | null;
  status: "processing" | "ready" | "failed";
  failureReason: string | null;
  /** 어느 사진으로 만들었는지(만드는 중이면 만들고 있는지) 알아보는 짧은 값. 표에는 없다. */
  photoKey: string;
};

type Made = { look: DogLook; kind: DogKind; coat: CoatLength; isSimilar: boolean };
type Result = { made: Made } | { failureReason: string };

// shortcut: 강아지를 만드는 API가 없어 이 브라우저에만 저장한다. 생기면 이 파일만 바꾼다.
const storageKey = (petId: string) => `pet-model:${petId}`;
/** 강아지를 나누지 않고 하나만 저장하던 때의 이름. 누구의 것인지 알 수 없어 옮기지 않고 지운다. */
const OLD_STORAGE_KEY = "pet-model";
const LOOK_URL = "/api/dog-look";
const TIMEOUT_MS = 125_000; // next.config.ts의 proxyTimeout보다 조금 길게
const LEAVE_MS = 300;
/** 3D 정보가 바뀌면 이미 떠 있는 화면에 알린다. detail은 바뀐 강아지의 petId다. */
const PET_MODEL_CHANGE = "pet-model-change";

function read(petId: string): PetModel | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey(petId)) ?? "null") as PetModel | null;
  } catch {
    return null; // 깨진 값은 없는 것으로 본다
  }
}

function write(petId: string, model: PetModel | null) {
  try {
    if (model) localStorage.setItem(storageKey(petId), JSON.stringify(model));
    else localStorage.removeItem(storageKey(petId));
  } catch (error) {
    console.error("3D 정보를 저장하지 못했어요.", error);
  }
  window.dispatchEvent(new CustomEvent(PET_MODEL_CHANGE, { detail: petId }));
}

/** 강아지를 나누지 않고 저장했던 옛 3D 정보를 지운다. */
export function removeOldPetModel(): void {
  try {
    localStorage.removeItem(OLD_STORAGE_KEY);
  } catch (error) {
    console.error("옛 3D 정보를 지우지 못했어요.", error);
  }
}

/** 사진 묶음을 알아보는 짧은 값(cyrb53). 서버 사진은 주소가 바뀌어도 같은 파일이면 같은 값이다. 휴대폰에서 http로 열면 crypto.subtle이 없어 직접 계산한다. */
export function photoKeyOf(images: PetImage[]): string {
  const text = images.map(({ angle, imageUrl }) => `${angle}:${photoPathOf(imageUrl)}`).sort().join("\n");
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** 사람이 몰려 서버가 바쁘면 isStopped가 될 때까지 다시 부탁한다. 그동안 화면은 "만드는 중"이다. */
async function requestLook(images: PetImage[], isStopped: () => boolean): Promise<Result> {
  try {
    const originals = toOriginals(images);
    const photos = originals.every(({ imageUrl }) => isDataUrl(imageUrl)) ? originals : await toDataUrls(originals);
    const sent = JSON.stringify({ images: photos.map(({ angle, imageUrl }) => ({ angle, imageUrl })) });
    const ask = () =>
      fetchOrBusy(LOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: sent,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    const response = await untilTaken(ask, isStopped);
    if (!response) return { failureReason: "unavailable" };
    const body = await response.json();
    if (!response.ok) return { failureReason: body.failureReason ?? "unavailable" };
    if (!isDogKind(body.kind) || !isCoatLength(body.coat)) return { failureReason: "error" };
    return { made: body as Made };
  } catch {
    // 새로고침하면 브라우저가 요청을 끊어 여기로 온다. 떠난 페이지는 기다린 뒤를 실행하지 못하므로
    // "만드는 중"이 그대로 남고, 다음 화면이 이어서 만든다.
    await new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
    return { failureReason: "unavailable" }; // 꺼져 있거나, 사진을 못 받았거나, 1시간 넘게 바쁘거나, JSON이 아닌 답
  }
}

// 온보딩에서 미리 시작한 것을 저장할 때 이어서 쓰려고 마지막 사진의 결과 하나만 기억한다.
// 사진을 올리면 주소가 바뀌므로 올리기 전의 사진(toOriginals)으로 알아본다.
type Work = { key: string; result: Promise<Result> };
let latest: Work | null = null;

function make(images: PetImage[]): Promise<Result> {
  const key = photoKeyOf(toOriginals(images));
  if (latest?.key === key) return latest.result;
  const work: Work = { key, result: requestLook(images, () => latest !== work) }; // 사진을 바꿨으면 그만둔다
  latest = work;
  void work.result.then((result) => {
    if ("failureReason" in result && latest === work) latest = null; // 실패는 기억하지 않고 다음에 다시 해 본다
  });
  return work.result;
}

function withCoat(look: PetLook, length: CoatLength, pickedBy: "ai" | "user"): Pick<PetModel, "baseModel" | "look"> {
  const { baseModel, furLength } = COAT_MODELS[look.kind][length];
  return { baseModel, look: { ...look, furLength, coat: { length, pickedBy } } };
}

/** 만드는 동안 로그인한 사람이 바뀌어도 결과는 처음 받은 petId에만 저장한다. */
async function build(petId: string, images: PetImage[], photoKey: string): Promise<void> {
  const before = read(petId);
  if (before?.photoKey !== photoKey || before.status !== "processing") {
    write(petId, { baseModel: before?.baseModel ?? null, look: before?.look ?? null, status: "processing", failureReason: null, photoKey });
  }
  const result = await make(images);
  const now = read(petId);
  // 그 사이 사진을 바꿨거나 지웠거나, 다른 탭이 먼저 끝냈으면 버린다.
  if (now?.photoKey !== photoKey || now.status !== "processing") return;
  if ("failureReason" in result) {
    write(petId, { ...now, status: "failed", failureReason: result.failureReason });
    return;
  }
  const { look, kind, coat, isSimilar } = result.made;
  const picked = withCoat({ ...look, kind, isSimilar, coat: { length: coat, pickedBy: "ai" } }, coat, "ai");
  write(petId, { ...now, ...picked, status: "ready", failureReason: null });
}

/** 이 강아지의 3D 정보가 바뀔 때마다 부른다. 다른 탭에서 바꾼 것도 알려 준다. 돌려주는 함수를 부르면 그만 듣는다. */
export function onPetModelChange(petId: string, listener: () => void): () => void {
  function onChange(event: Event) {
    if ((event as CustomEvent<string>).detail === petId) listener();
  }
  function onStorage({ key }: StorageEvent) {
    if (key === storageKey(petId) || key === null) listener(); // null: 저장된 것을 모두 지웠다
  }
  window.addEventListener(PET_MODEL_CHANGE, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PET_MODEL_CHANGE, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export async function fetchPetModel(petId: string): Promise<PetModel | null> {
  return read(petId);
}

/** 등록하기 전이라 petId가 없을 때 미리 만들기 시작한다. 저장하지 않고, 같은 사진으로 syncPetModel을 부를 때 쓴다. */
export function prepareModel(images: PetImage[]): void {
  if (images.length > 0) void make(images);
}

/**
 * 저장된 사진에 3D 정보를 맞춘다. 화면을 열 때와 프로필을 저장한 뒤에 부른다.
 * 사진이 그대로면 다시 만들지 않고, 만들다 멈춘 것은 다시 시작한다. 실패한 것은 "다시 시도"를 기다린다.
 */
export async function syncPetModel(petId: string, images: PetImage[]): Promise<void> {
  if (images.length === 0) {
    if (read(petId)) write(petId, null);
    return;
  }
  const photoKey = photoKeyOf(images);
  const saved = read(petId);
  if (saved?.photoKey === photoKey && saved.status !== "processing") return;
  await build(petId, images, photoKey);
}

/**
 * 이 강아지의 3D 정보를 지금 한 번, 그리고 바뀔 때마다 알려 준다. 없거나 사진이 바뀌었으면 만들기 시작한다.
 * 로그인하지 않았거나 강아지가 없으면(null) 아무것도 하지 않는다. 돌려주는 함수를 부르면 그만 알린다.
 */
export function watchPetModel(dog: DogProfile | null, onModel: (petId: string, model: PetModel | null) => void): () => void {
  if (!dog) return () => {};
  const { petId } = dog;
  let isStopped = false;
  const report = (error: unknown) => console.error("3D 정보를 불러오지 못했어요.", error);
  async function load() {
    const model = await fetchPetModel(petId);
    if (!isStopped) onModel(petId, model);
  }
  const stopListening = onPetModelChange(petId, () => void load().catch(report));
  syncPetModel(petId, imagesOf(dog)).catch(report);
  load().catch(report);
  return () => {
    isStopped = true;
    stopListening();
  };
}

/** 실패한 뒤 같은 사진으로 다시 만든다. */
export async function retryPetModel(petId: string, images: PetImage[]): Promise<void> {
  if (images.length === 0) return syncPetModel(petId, images);
  await build(petId, images, photoKeyOf(images));
}

/** 사용자가 털 길이를 바꾼다. 사진은 다시 읽지 않는다. */
export async function changeCoat(petId: string, length: CoatLength): Promise<void> {
  const saved = read(petId);
  if (saved?.look) write(petId, { ...saved, ...withCoat(saved.look, length, "user") });
}
