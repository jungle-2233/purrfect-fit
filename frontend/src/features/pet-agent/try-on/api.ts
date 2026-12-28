import type { ClothItem } from "@/components/dog-3d/clothItem";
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

/** 백엔드가 만든 3D 옷. 백엔드에 연결하지 못했으면 null */
async function fetchMade(productId: string): Promise<MadeClothes | null> {
  const path = `/api/products/${encodeURIComponent(productId)}/clothes`;
  return apiRequest<MadeClothes>(path, { cache: "no-store", skipRefresh: true }).catch(() => null);
}

/** 미리 만들어 둔 3D 옷이 있는 상품들. 목록을 못 읽으면 비어 있다. */
export async function fetchPreparedIds(): Promise<string[]> {
  return Object.keys(await readJson<Record<string, ColorEntry[]>>(`${FOLDER}index.json`).catch(() => ({})));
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

/** 이 상품의 3D 옷을 색상마다 하나씩 불러온다. 아직 없으면 clothes가 비어 있고, 만드는 중이면 isMaking이 true다. */
export async function fetchProductClothes(
  productId: string,
): Promise<{ clothes: ProductCloth[]; isMaking: boolean }> {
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
