import type { ProductDetail } from "@/entities/product/api";
import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";

/** short: 옷 카드에 넣는 한 줄. 예: "M이 가장 가깝지만 가슴이 8cm 남아요" */
export type SizeText = { title: string; reason: string | null; short: string; badge?: SizeBadge };

/** 상품 카드의 짧은 판정. 예: "M 조금 커요" */
export type SizeBadge = { isSafe: boolean; text: string };

/** 카드에 쓰는 한마디. 전체 판정을 정한 부위로 말하고, 가슴이면 부위 이름을 뺀다. */
function shortVerdict(size: SizeVerdict): string {
  if (size.verdict === "fit") return "잘 맞아요";
  const part = (["chest", "neck", "back"] as const).find(key => size[key].verdict === size.verdict && size[key].slackCm !== null);
  if (size.verdict === "unfit" && !part) return "안 맞아요"; // 하네스처럼 몸 치수 범위와 견주면 얼마나 벗어났는지는 모른다
  if (size.verdict === "unknown" || !part) return "확인 필요";
  const isSmall = size[part].slackCm! <= 5; // reasonOf와 같은 기준
  const word = part === "back" ? (isSmall ? "짧아요" : "길어요") : isSmall ? "작아요" : "커요";
  return [{ chest: "", neck: "목이", back: "등이" }[part], size.verdict === "ambiguous" && "조금", word].filter(Boolean).join(" ");
}

/** 상품 전체 추천과 독립적으로, 한 사이즈의 판정만 안내한다. */
export function fittingText(result: ProductSizeVerdict, label: string, chest?: number | null, previous = false): SizeText | null {
  const size = result.sizes.find(s => s.sizeLabel === label);
  if (!size) return null;
  const status = { fit: "맞음", ambiguous: "애매", unfit: "안 맞음", unknown: "확인 필요" };
  const title = `${label} ${status[size.verdict]}`;
  const basis = chest ? `${previous ? "이전 " : ""}가슴 ${chest}cm` : null;
  const slack = size.chest.slackCm;
  const reason = slack == null ? null : slack < 0 ? `가슴 ${-slack}cm 부족` : `가슴 여유 ${slack}cm`;
  return {
    title, reason, short: [basis, title, reason].filter(Boolean).join(" · "),
    // 체중이 변하기 전 치수로 한 임시 판정은 맞는지 말하지 않는다. 다시 재 달라는 안내는 ProfileChangeCard가 한 번만 한다
    badge: {
      isSafe: size.verdict === "fit" && !previous,
      // 줄이 바뀌어도 "조금 커요" 같은 판정이 중간에서 나뉘지 않게 띄어쓰기를 줄바꿈 없는 공백으로 바꾼다
      text: previous && reason ? `${label} · ${reason}` : `${label} ${shortVerdict(size)}`.replaceAll(" ", "\u00a0"),
    },
  };
}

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

/**
 * 입혀 본 옷의 판정을 글로 바꾼다. 판정이 없거나 모르면 null
 * @param wornSize 지금 입은 사이즈. 맞는 사이즈가 없을 때 추천으로 보이지 않게 미리보기라고 적는다
 */
export function sizeText(result: ProductSizeVerdict | null, wornSize?: string | null): SizeText | null {
  if (!result) return null;
  const find = (sizeId: string | null) => result.sizes.find((size) => size.sizeId === sizeId);
  if (result.verdict === "fit") {
    const recommended = find(result.recommendedSizeId);
    if (!recommended) return null;
    const { sizeLabel } = recommended;
    return { title: `우리 아이 추천 사이즈는 ${withIeyo(sizeLabel)}`, reason: null, short: `${sizeLabel} 사이즈를 추천해요` };
  }
  const fits = result.sizes.filter(({ verdict }) => verdict === "fit").map(({ sizeLabel }) => sizeLabel);
  if (result.verdict === "unknown" && fits.length > 1) { // 판매자가 안내한 몸 치수 범위가 겹치면 서버가 하나를 고르지 않는다
    const reason = "판매자 안내를 보고 골라 주세요";
    return { title: "맞는 사이즈가 여러 개예요", reason, short: `${fits.join(", ")} 사이즈가 모두 맞아요. ${reason}` };
  }
  const closest = find(result.closestSizeId);
  const hasSlack = result.sizes.some((size) => PARTS.some(({ key }) => size[key].slackCm !== null));
  if (result.verdict === "unfit" && !hasSlack) { // 범위와 견주면 얼마나 벗어났는지는 모른다
    const reason = "판매자가 안내한 몸 치수 범위를 벗어나요";
    return { title: "맞는 사이즈가 없어요", reason, short: `${wornSize ? `${wornSize} 미리보기 · ` : ""}맞는 사이즈가 없어요. ${reason}` };
  }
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

type Detail = Pick<ProductDetail, "sizes" | "options" | "sizeMeasureType"> & Partial<Pick<ProductDetail, "category">>;

interface SizeNoteInput {
  /** 로그인 전이거나 판정을 받지 못했으면 null */
  verdict: ProductSizeVerdict | null;
  /** 상품 정보를 받지 못했으면 undefined */
  product?: Detail;
  pet: string;
  /** 지금 입은 사이즈 */
  wornSize?: string;
  /** 3D 옷에 사이즈표가 없어 입은 크기를 짐작했는지 */
  isGuessed?: boolean;
}

const MEASURES = [
  { key: "neck", cm: "neckCm", label: "목둘레" },
  { key: "chest", cm: "chestCm", label: "가슴둘레" },
  { key: "back", cm: "backCm", label: "등 길이" },
] as const;

const NO_CHART = "사이즈표가 없는 옷이에요. 입은 크기는 예시예요";

/** 추천 사이즈를 살 수 없으면 살 수 있는 다른 맞는 사이즈를, 그것도 없으면 살 수 없는 이유를 알려 준다. */
function notForSale(verdict: ProductSizeVerdict, { options }: Detail, pet: string): string | null {
  const fits = verdict.sizes.filter((size) => size.verdict === "fit");
  const linked = (sizeId: string) => options.filter((option) => option.sizeId === sizeId);
  const onSale = fits.filter(({ sizeId }) => linked(sizeId).some(({ stock }) => stock > 0));
  const recommended = fits.find(({ sizeId }) => sizeId === verdict.recommendedSizeId);
  if (!recommended || onSale.includes(recommended)) return null;
  if (onSale.length) {
    const why = linked(recommended.sizeId).length ? "품절이라" : "지금 살 수 없어서";
    return `${recommended.sizeLabel} 사이즈는 ${why} ${pet} 치수로 ${onSale[0].sizeLabel} 사이즈를 추천해요`;
  }
  const unsold = fits.find(({ sizeId }) => !linked(sizeId).length);
  return unsold ? `${pet}에게 맞는 ${unsold.sizeLabel} 사이즈는 지금 살 수 없어요`
    : `${pet}에게 맞는 ${fits[0].sizeLabel} 사이즈가 품절이에요`;
}

/** 옷 카드의 사이즈 안내. 우리 아이 치수가 없어서 모르면 넣어야 할 치수를, 그 밖에는 문구를 준다. */
export function sizeNote({ verdict, product, pet, wornSize, isGuessed }: SizeNoteInput): { dogParts: string[] } | string | null {
  const text = sizeText(verdict, wornSize);
  if (text?.reason) return text.short;
  const isUnknown = verdict?.verdict === "unknown";
  if (product ? !product.sizes.length : isGuessed) return NO_CHART;
  if (verdict && product && isUnknown) {
    const isRange = product.sizeMeasureType === "body" && product.category === "outdoor"; // 하네스처럼 권장 몸 치수 범위와 견준다
    if (product.sizeMeasureType !== "garment" && !isRange) return "사이즈표의 기준을 알 수 없어서 추천하기 어려워요";
    // 이때는 사이즈표에 있는 부위만 본다. 하네스 표에는 등 길이가 없다
    const judged = MEASURES.filter(({ cm }) => !isRange || product.sizes.some((size) => size[cm] !== null));
    const none = judged.filter(({ cm }) => product.sizes.every((size) => size[cm] === null));
    if (none.length) return `이 옷은 ${none.map(({ label }) => label).join(", ")} 치수가 없어서 추천하기 어려워요`;
    // 옷 치수가 있는데도 판정하지 못한 부위는 우리 아이 치수가 없는 것이다
    const dogParts = judged.filter(({ key, cm }) =>
      product.sizes.some((size) => size[cm] !== null && verdict.sizes.find(({ sizeId }) => sizeId === size.sizeId)?.[key].verdict === "unknown"));
    if (dogParts.length) return { dogParts: dogParts.map(({ label }) => label) };
    const some = judged.filter(({ cm }) => product.sizes.some((size) => size[cm] === null));
    return `이 옷은 일부 사이즈의 ${some.map(({ label }) => label).join(", ")} 치수가 없어서 추천하기 어려워요`;
  }
  if (!text) return null;
  return (verdict && product && notForSale(verdict, product, pet)) ?? `${pet} 치수로 ${text.short}`;
}
