type Kind = "grooming" | "hotel";
type Review = { kind: Kind; date: string; rating: number; body: string };
type Result =
  | { status: "saved"; review: Review }
  | { status: "empty" | "unavailable" | "invalid" };

export function readReview(key: string, kind: Kind): Result {
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) return { status: "empty" };
  try {
    const item = JSON.parse(raw);
    if (item?.kind === kind && typeof item.body === "string" && item.body.trim()
        && typeof item.date === "string" && /^\d{4}\.\d{2}\.\d{2}$/.test(item.date)
        && Number.isInteger(item.rating) && item.rating >= 1 && item.rating <= 5) {
      return { status: "saved", review: { kind, date: item.date, body: item.body, rating: item.rating } };
    }
  } catch {
    // 읽기는 성공했지만 JSON이 손상된 경우다.
  }
  return { status: "invalid" };
}

type KeyFor = (kind: Kind) => string;

export function loadPreview(keyFor: KeyFor) {
  const saved: Review[] = [];
  const invalid: Kind[] = [];
  const unavailable: Kind[] = [];
  for (const kind of ["grooming", "hotel"] as const) {
    const result = readReview(keyFor(kind), kind);
    if (result.status === "saved") saved.push(result.review);
    if (result.status === "invalid") invalid.push(kind);
    if (result.status === "unavailable") unavailable.push(kind);
  }
  const resetMode = invalid.length ? "invalid" : unavailable.length || !saved.length ? "none" : "all";
  return { saved, invalid, unavailable, resetMode };
}

export function clearInvalidReviews(kinds: Kind[], keyFor: KeyFor) {
  for (const kind of kinds) {
    const key = keyFor(kind);
    // 확인창이 열린 동안 다른 탭에서 복구한 후기는 보존한다.
    if (readReview(key, kind).status === "invalid") localStorage.removeItem(key);
  }
}
