import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";

/** short: 옷 카드에 넣는 한 줄. 예: "M이 가장 가깝지만 가슴이 8cm 남아요" */
export type SizeText = { title: string; reason: string | null; short: string };

const PARTS = [
  { key: "neck", label: "목", small: "작아요" },
  { key: "chest", label: "가슴", small: "작아요" },
  { key: "back", label: "등", small: "짧아요" },
] as const;

const CLOSED_LETTERS = "LMNR013678"; // 엘, 엠, 엔, 알, 영, 일, 삼, 육, 칠, 팔. 소리 내어 읽으면 받침으로 끝난다

/** 소리 내어 읽었을 때 받침으로 끝나는지에 맞춰 붙인다. */
function withEnding(label: string, afterClosed: string, afterOpen: string): string {
  const last = label.trim().slice(-1).toUpperCase();
  const code = last.charCodeAt(0) - 0xac00;
  const closed = code >= 0 && code <= 11171 ? code % 28 > 0 : last !== "" && CLOSED_LETTERS.includes(last);
  return `${label}${closed ? afterClosed : afterOpen}`;
}

/** 사이즈 이름에 "이에요/예요"를 붙인다. 예: "M이에요", "S예요", "2호예요" */
export function withIeyo(label: string): string {
  return withEnding(label, "이에요", "예요");
}

/** 전체 판정이 안 맞음이나 애매함이 된 부위만 적는다. 말투는 상품 상세의 사이즈 판정과 같다. */
function reasonOf(size: SizeVerdict, verdict: ProductSizeVerdict["verdict"]): string {
  return PARTS.flatMap(({ key, label, small }) => {
    const { verdict: part, slackCm } = size[key];
    if (part !== verdict || slackCm === null) return [];
    if (slackCm < 0) return [`${label}이 ${-slackCm}cm ${small}`];
    // 여유 5cm까지는 남아서 걸리는 일이 없다. 여기서 걸렸다면 여유가 모자란 것이다.
    return [slackCm <= 5 ? `${label} 여유가 ${slackCm}cm뿐이에요` : `${label}이 ${slackCm}cm 남아요`];
  }).join(", ");
}

/** 입혀 본 옷의 판정을 글로 바꾼다. 판정이 없거나 모르면 null */
export function sizeText(result: ProductSizeVerdict | null): SizeText | null {
  if (!result) return null;
  const find = (sizeId: string | null) => result.sizes.find((size) => size.sizeId === sizeId);
  if (result.verdict === "fit") {
    const recommended = find(result.recommendedSizeId);
    if (!recommended) return null;
    const { sizeLabel } = recommended;
    return { title: `우리 아이 추천 사이즈는 ${withIeyo(sizeLabel)}`, reason: null, short: `${sizeLabel} 사이즈를 추천해요` };
  }
  const closest = find(result.closestSizeId);
  if (!closest || result.verdict === "unknown") return null;
  const reason = reasonOf(closest, result.verdict);
  if (!reason) return null; // 가장 가까운 사이즈는 이유와 함께만 보여 준다
  const title = result.verdict === "unfit" ? "맞는 사이즈가 없어요" : "맞는지 애매해요";
  const near = `${withEnding(closest.sizeLabel, "이", "가")} 가장 가깝지만 ${reason}`;
  return {
    title: `${title}. 가장 가까운 건 ${withIeyo(closest.sizeLabel)}`,
    reason,
    short: result.verdict === "unfit" ? `맞는 사이즈가 없어요. ${near}` : near,
  };
}
