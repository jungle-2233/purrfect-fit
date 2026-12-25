import type { ClothItem } from "@/components/dog-3d/clothItem";

const FOLDER = "/dress-test/";

/** 옷 한 벌의 파일(item.json, 무늬 그림, 작은 사진)이 있는 폴더 주소 */
export function clothUrl(productId: string) {
  return `${FOLDER}${productId}/`;
}

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

/** 입혀 볼 옷 목록. index.json에 적힌 상품만 불러온다. */
export async function fetchTestClothes(): Promise<ClothItem[]> {
  const productIds = await readJson<string[]>(`${FOLDER}index.json`);
  return Promise.all(productIds.map((id) => readJson<ClothItem>(`${clothUrl(id)}item.json`)));
}
