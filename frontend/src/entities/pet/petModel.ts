import { COAT_MODELS, isCoatLength, isDogKind, type CoatLength, type DogKind } from "./coatModels";
import type { DogLook } from "./dogLook";
import type { PetImage } from "./types";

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
const STORAGE_KEY = "pet-model";
const LOOK_URL = "/api/dog-look";
const TIMEOUT_MS = 125_000; // next.config.ts의 proxyTimeout보다 조금 길게
const LEAVE_MS = 300;
/** 3D 정보가 바뀌면 이미 떠 있는 화면에 알린다. */
const PET_MODEL_CHANGE = "pet-model-change";

function read(): PetModel | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as PetModel | null;
  } catch {
    return null; // 깨진 값은 없는 것으로 본다
  }
}

function write(model: PetModel | null) {
  try {
    if (model) localStorage.setItem(STORAGE_KEY, JSON.stringify(model));
    else localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error("3D 정보를 저장하지 못했어요.", error);
  }
  window.dispatchEvent(new Event(PET_MODEL_CHANGE));
}

/** 사진 묶음을 알아보는 짧은 값(cyrb53). 휴대폰에서 http로 열면 crypto.subtle이 없어 직접 계산한다. */
export function photoKeyOf(images: PetImage[]): string {
  const text = images.map(({ angle, imageUrl }) => `${angle}:${imageUrl}`).sort().join("\n");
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

async function requestLook(images: PetImage[]): Promise<Result> {
  try {
    const response = await fetch(LOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: images.map(({ angle, imageUrl }) => ({ angle, imageUrl })) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json();
    if (!response.ok) return { failureReason: body.failureReason ?? "unavailable" };
    if (!isDogKind(body.kind) || !isCoatLength(body.coat)) return { failureReason: "error" };
    return { made: body as Made };
  } catch {
    // 새로고침하면 브라우저가 요청을 끊어 여기로 온다. 떠난 페이지는 기다린 뒤를 실행하지 못하므로
    // "만드는 중"이 그대로 남고, 다음 화면이 이어서 만든다.
    await new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
    return { failureReason: "unavailable" }; // 꺼져 있거나, 너무 오래 걸리거나, JSON이 아닌 답
  }
}

// 온보딩에서 미리 시작한 것을 저장할 때 이어서 쓰려고 마지막 사진의 결과 하나만 기억한다.
let latest: { photoKey: string; result: Promise<Result> } | null = null;

function make(images: PetImage[], photoKey: string): Promise<Result> {
  if (latest?.photoKey === photoKey) return latest.result;
  const work = { photoKey, result: requestLook(images) };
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

async function build(images: PetImage[], photoKey: string): Promise<void> {
  const before = read();
  if (before?.photoKey !== photoKey || before.status !== "processing") {
    write({ baseModel: before?.baseModel ?? null, look: before?.look ?? null, status: "processing", failureReason: null, photoKey });
  }
  const result = await make(images, photoKey);
  const now = read();
  // 그 사이 사진을 바꿨거나 지웠거나, 다른 탭이 먼저 끝냈으면 버린다.
  if (now?.photoKey !== photoKey || now.status !== "processing") return;
  if ("failureReason" in result) {
    write({ ...now, status: "failed", failureReason: result.failureReason });
    return;
  }
  const { look, kind, coat, isSimilar } = result.made;
  const picked = withCoat({ ...look, kind, isSimilar, coat: { length: coat, pickedBy: "ai" } }, coat, "ai");
  write({ ...now, ...picked, status: "ready", failureReason: null });
}

/** 3D 정보가 바뀔 때마다 부른다. 다른 탭에서 바꾼 것도 알려 준다. 돌려주는 함수를 부르면 그만 듣는다. */
export function onPetModelChange(listener: () => void): () => void {
  function onStorage({ key }: StorageEvent) {
    if (key === STORAGE_KEY || key === null) listener(); // null: 저장된 것을 모두 지웠다
  }
  window.addEventListener(PET_MODEL_CHANGE, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PET_MODEL_CHANGE, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export async function fetchPetModel(): Promise<PetModel | null> {
  return read();
}

/** 프로필을 저장하기 전에 미리 만들기 시작한다. 결과는 같은 사진으로 syncPetModel을 부를 때 쓴다. */
export function prepareModel(images: PetImage[]): void {
  if (images.length === 0) return;
  const photoKey = photoKeyOf(images);
  const saved = read();
  if (saved?.photoKey !== photoKey || saved.status !== "ready") void make(images, photoKey);
}

/** 저장된 사진에 3D 정보를 맞춘다. 사진이 그대로면 다시 만들지 않고, 만들다 멈춘 것은 다시 시작한다. */
export async function syncPetModel(images: PetImage[]): Promise<void> {
  if (images.length === 0) {
    if (read()) write(null);
    return;
  }
  const photoKey = photoKeyOf(images);
  const saved = read();
  if (saved?.photoKey === photoKey && saved.status !== "processing") return;
  await build(images, photoKey);
}

/** 실패한 뒤 같은 사진으로 다시 만든다. */
export async function retryPetModel(images: PetImage[]): Promise<void> {
  if (images.length === 0) return syncPetModel(images);
  await build(images, photoKeyOf(images));
}

/** 사용자가 털 길이를 바꾼다. 사진은 다시 읽지 않는다. */
export async function changeCoat(length: CoatLength): Promise<void> {
  const saved = read();
  if (saved?.look) write({ ...saved, ...withCoat(saved.look, length, "user") });
}
