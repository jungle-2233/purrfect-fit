import type { ClothItem } from "@/components/dog-3d/clothItem";

// 상품마다 색상별 3D 옷이 있는 곳. 상품을 등록할 때 3D 옷을 만드는 API가 생기면 이 파일만 바꾼다.
const FOLDER = "/product-clothes/";

type ColorEntry = { folder: string; color: string; hex: string };

/** 한 가지 색상의 3D 옷 */
export type ProductCloth = {
  item: ClothItem;
  /** 무늬 그림이 있는 폴더 주소. "/"로 끝난다. */
  baseUrl: string;
  color: string;
  /** 색상 버튼에 칠할 색 */
  hex: string;
};

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

/** 이 상품의 3D 옷을 색상마다 하나씩 불러온다. 아직 만들지 않은 상품이면 비어 있다. */
export async function fetchProductClothes(productId: string): Promise<ProductCloth[]> {
  const index = await readJson<Record<string, ColorEntry[]>>(`${FOLDER}index.json`);
  return Promise.all(
    (index[productId] ?? []).map(async ({ folder, color, hex }) => {
      const baseUrl = `${FOLDER}${folder}/`;
      return { item: await readJson<ClothItem>(`${baseUrl}item.json`), baseUrl, color, hex };
    }),
  );
}
