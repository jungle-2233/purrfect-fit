import { EMPTY_PRODUCT, emptyRow, type ProductForm } from "./productForm";

// 같은 컴퓨터를 다른 판매자가 쓸 수 있어 회원마다 따로 둔다
const keyOf = (userId: string) => `seller-product-draft:${userId}`;

/** 쓰던 글자를 이 브라우저에 남긴다. 사진은 남기지 않는다. 저장 공간을 못 쓰면 false다. */
export function saveDraft(userId: string, form: ProductForm): boolean {
  try {
    localStorage.setItem(keyOf(userId), JSON.stringify(form));
    return true;
  } catch {
    return false;
  }
}

export function readDraft(userId: string): ProductForm | null {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(userId)) ?? "null");
    if (!saved || !Array.isArray(saved.rows) || !saved.rows.length || !Array.isArray(saved.tags)) return null;
    // 저장한 뒤 화면에 칸이 늘었어도 이어 쓸 수 있게 빈 값으로 채운다
    return { ...EMPTY_PRODUCT, ...saved, rows: saved.rows.map((row: object) => ({ ...emptyRow(), ...row })) };
  } catch {
    return null;
  }
}

export function clearDraft(userId: string) {
  try {
    localStorage.removeItem(keyOf(userId));
  } catch {
    // 저장 공간을 못 쓰면 지울 것도 없다
  }
}
