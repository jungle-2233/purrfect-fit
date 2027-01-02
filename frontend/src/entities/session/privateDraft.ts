/** 이 말로 시작하는 이름으로 sessionStorage에 저장한 글은 로그아웃하면 지운다. */
export const PRIVATE_DRAFT = "private-draft:";

export function clearPrivateDrafts(storage: Storage = sessionStorage) {
  for (const key of Object.keys(storage)) {
    if (key.startsWith(PRIVATE_DRAFT)) storage.removeItem(key);
  }
}
