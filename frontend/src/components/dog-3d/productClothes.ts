import type { ClothItem } from "./clothItem";
import { apiRequest } from "@/lib/apiClient";

// 상품을 등록하면 백엔드가 3D 옷을 저절로 만든다(backend/app/product_models).
// 처음부터 있던 상품은 상세 사진이 DB에 없어, 미리 만들어 눈으로 확인한 옷을 여기에 두고 먼저 쓴다
const FOLDER = "/product-clothes/";

type ColorEntry = { folder: string; color: string; hex: string };

type MadeClothes = {
  status: "none" | "processing" | "ready" | "failed";
  clothes: { color: string; hex: string; item: ClothItem; textureUrl: string }[];
};

/** 한 가지 색상의 3D 옷 */
export type ProductCloth = {
  item: ClothItem;
  /** item.textureUrl의 앞에 붙일 주소. 비어 있으면 textureUrl이 전체 주소다. */
  baseUrl: string;
  color: string;
  /** 색상 버튼에 칠할 색 */
  hex: string;
};

const files = new Map<string, Promise<unknown>>(); // 한 번 읽은 파일은 다시 받지 않는다
const FRESH_MS = 10 * 60_000; // 무늬 그림의 주소는 15분 동안만 열린다(backend/app/core/storage.py)
const madeClothes = new Map<string, { answer: Promise<MadeClothes | null>; askedAt: number }>();
const received = new Map<string, ProductCloth[]>(); // 앞서 받은 3D 옷

async function download(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

async function readJson<T>(url: string): Promise<T> {
  const file = files.get(url) ?? download(url);
  files.set(url, file);
  try {
    return (await file) as T;
  } catch (error) {
    files.delete(url); // 못 읽었으면 다음에 다시 받는다
    throw error;
  }
}

/** 백엔드가 만든 3D 옷. 백엔드에 연결하지 못했으면 null. 다 만들어진 옷은 한동안 다시 묻지 않아, 미리 받아 두면 누를 때 기다리지 않는다. */
async function fetchMade(productId: string): Promise<MadeClothes | null> {
  const last = madeClothes.get(productId);
  if (last && Date.now() - last.askedAt < FRESH_MS) return last.answer;
  const path = `/api/products/${encodeURIComponent(productId)}/clothes`;
  const answer = apiRequest<MadeClothes>(path, { cache: "no-store", skipRefresh: true }).catch(() => null);
  madeClothes.set(productId, { answer, askedAt: Date.now() });
  if ((await answer)?.status !== "ready") madeClothes.delete(productId); // 만드는 중이거나 못 받았으면 다음에 다시 묻는다
  return answer;
}

/** 미리 만들어 둔 3D 옷이 있는 상품들. 첫 화면의 옷 목록에 쓰여서 모자와 신발은 뺀다. 목록을 못 읽으면 비어 있다. */
export async function fetchPreparedIds(): Promise<string[]> {
  const index = await readJson<Record<string, ColorEntry[]>>(`${FOLDER}index.json`).catch(() => ({}));
  return Object.entries(index).filter(([, [first]]) => !/^(head|foot)wear-/.test(first.folder)).map(([productId]) => productId);
}

async function fetchPrepared(productId: string): Promise<ProductCloth[]> {
  const index = await readJson<Record<string, ColorEntry[]>>(`${FOLDER}index.json`);
  return Promise.all(
    (index[productId] ?? []).map(async ({ folder, color, hex }) => {
      const baseUrl = `${FOLDER}${folder}/`;
      return { item: await readJson<ClothItem>(`${baseUrl}item.json`), baseUrl, color, hex };
    }),
  );
}

/** public 안의 폴더에 미리 만들어 둔 3D 옷 한 벌을 불러온다. 상품 목록과 상관없이 첫 화면에서 보여 줄 때 쓴다. */
export async function fetchClothFolder(folder: string): Promise<{ item: ClothItem; baseUrl: string }> {
  const baseUrl = `/${folder}/`;
  return { item: await readJson<ClothItem>(`${baseUrl}item.json`), baseUrl };
}

/** 이 상품의 3D 옷을 앞서 받아 두었으면 기다리지 않고 준다. 없거나 그림의 주소가 닫힐 때가 되었으면 null */
export function lastClothes(productId: string): ProductCloth[] | null {
  const made = madeClothes.get(productId);
  return made && Date.now() - made.askedAt >= FRESH_MS ? null : received.get(productId) ?? null;
}

/** ready 입혀 볼 수 있음, making 만드는 중, none 없음 */
export type ClothStatus = "ready" | "making" | "none";

/** 이 상품을 입혀 볼 수 있는지. 확인하지 못했으면 없다고 하지 않고 null을 준다. */
export async function fetchClothStatus(productId: string): Promise<ClothStatus | null> {
  try {
    const index = await readJson<Record<string, ColorEntry[]>>(`${FOLDER}index.json`);
    if (index[productId]?.length) return "ready";
  } catch {
    return null;
  }
  const made = await fetchMade(productId);
  if (!made) return null;
  if (made.clothes.length) return "ready"; // 다시 만드는 중이어도 전에 만든 옷을 입힌다
  return made.status === "processing" ? "making" : "none";
}

/** 이 상품의 3D 옷을 색상마다 하나씩 불러온다. 아직 없으면 clothes가 비어 있고, 만드는 중이면 isMaking이 true다. */
export async function fetchProductClothes(
  productId: string,
): Promise<{ clothes: ProductCloth[]; isMaking: boolean }> {
  const found = await findClothes(productId);
  if (found.clothes.length) received.set(productId, found.clothes);
  return found;
}

async function findClothes(productId: string): Promise<{ clothes: ProductCloth[]; isMaking: boolean }> {
  const prepared = await fetchPrepared(productId);
  if (prepared.length) return { clothes: prepared, isMaking: false };
  const made = await fetchMade(productId);
  const clothes = (made?.clothes ?? []).map(({ textureUrl, item, color, hex }) => ({
    item: { ...item, textureUrl },
    baseUrl: "",
    color,
    hex,
  }));
  return { clothes, isMaking: made?.status === "processing" };
}
