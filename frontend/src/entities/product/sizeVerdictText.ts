import { categoryName, type PurchaseProduct } from "./api";
import { sizeEstimateText } from "./sizeEstimateText";
import type { ProductSizeVerdict, SizeVerdict } from "./sizeVerdict";
import { withParticle } from "@/lib/particle";
import type { DogProfile } from "@/entities/pet/types";

type Item = Pick<PurchaseProduct, "sizes" | "sizeMeasureType" | "isStretchy" | "options" | "soldOut" | "category">;
type Dog = Pick<DogProfile, "name" | "neckCm" | "chestCm" | "backCm">;
export type SizeVerdictText = { badge: string; title: string; lines: string[]; missing: MeasurePart[] };

const PARTS = [
  { key: "neck", cm: "neckCm", minCm: "neckMinCm", label: "목", full: "목둘레", small: "작아요" },
  { key: "chest", cm: "chestCm", minCm: "chestMinCm", label: "가슴", full: "가슴둘레", small: "작아요" },
  { key: "back", cm: "backCm", minCm: "backMinCm", label: "등", full: "등 길이", small: "짧아요" },
] as const;
type Part = (typeof PARTS)[number];
/** 넣으면 판정할 수 있는 아이 치수 */
export type MeasurePart = Pick<Part, "cm" | "full">;

const ASK_SELLER = "사기 전에 판매자에게 확인해 주세요.";
const NOT_STRETCHY = "신축성이 충분한지 확인하기 어려워, 늘어나지 않는 옷을 기준으로 판정했어요.";

/** 하네스처럼 판매자가 안내한 몸 치수 범위와 바로 견주는 상품인지. 여유(cm)는 없고 범위 안인지만 안다. */
function isBodyRange({ category, sizeMeasureType }: Item): boolean {
  return sizeMeasureType === "body" && category === categoryName("outdoor");
}

function misfit({ label, small }: Part, slack: number): string {
  if (slack < 0) return `${withParticle(label, "이", "가")} ${-slack}cm ${small}`;
  // 여유 5cm까지는 남아서 걸리는 일이 없다. 여기서 걸렸다면 여유가 모자란 것이다.
  if (slack <= 5) return `${label} 여유가 ${slack}cm뿐이에요`;
  return `${withParticle(label, "이", "가")} ${slack}cm 남아요`;
}

/** 맞지 않거나 애매한 부위의 이유. 예: ["목이 11cm 남아요", "등이 1cm 짧아요"] */
export function misfits(size: SizeVerdict): string[] {
  return PARTS.flatMap((part) => {
    const { verdict, slackCm } = size[part.key];
    if (slackCm === null) return verdict === "unfit" ? [`${part.full}가 판매자 안내 범위를 벗어나요`] : [];
    return verdict === "fit" ? [] : [misfit(part, slackCm)];
  });
}

function slacks(size: SizeVerdict): string {
  const known = PARTS.filter(({ key }) => size[key].slackCm !== null);
  if (known.length === 0) return "치수가 맞아요.";
  return `여유 · ${known.map(({ key, label }) => `${label} ${size[key].slackCm}cm`).join(" · ")}`;
}

export function bodyRangeReason(size: SizeVerdict): string {
  const measured = PARTS.filter(({ key }) => size[key].verdict === size.verdict).map(({ full }) => full);
  const subject = measured.length ? `${measured.join("·")} 치수가` : "반려견의 실측이";
  return `${subject} 판매자 권장 범위${size.verdict === "fit" ? "에 들어요" : "를 벗어나요"}.`;
}

/** 살 수 없는 이유. 살 수 있으면 null이다. 옵션이 없으면 치수표에만 있고 팔지 않는 사이즈다. */
function whyNotForSale(item: Item, sizeId: string): string | null {
  const options = item.options.filter((option) => option.sizeId === sizeId);
  if (!item.soldOut && options.length === 0) return "지금 살 수 없어요";
  return item.soldOut || options.every((option) => option.stock <= 0) ? "지금 품절이에요" : null;
}

function unknownLines({ sizes }: ProductSizeVerdict, item: Item, missing: Part[]): string[] {
  if (item.sizes.length === 0) return [`상품에 사이즈표가 없어요. ${ASK_SELLER}`];
  if (item.sizeMeasureType === null) return [`사이즈표가 옷 치수인지 몸 치수인지 적혀 있지 않아요. ${ASK_SELLER}`];
  if (missing.length > 0) return [`우리 아이의 ${missing.map(({ full }) => full).join(", ")}를 넣으면 비교할 수 있어요.`];
  if (item.sizeMeasureType === "body") return [`권장 몸 치수표에서 맞는 사이즈를 확정하지 못했어요. ${ASK_SELLER}`];

  const unknown = sizes.filter(({ verdict }) => verdict === "unknown");
  const size = unknown.find((candidate) => misfits(candidate).length === 0) ?? unknown[0];
  if (!size) return [`이 사이즈표로 맞는 사이즈를 확인하지 못했어요. ${ASK_SELLER}`];
  const fits = PARTS.filter(({ key }) => size[key].verdict === "fit").map(({ label }) => label);
  const blank = PARTS.filter(({ key }) => size[key].verdict === "unknown").map(({ full }) => full);
  const known = [...(fits.length > 0 ? [`${withParticle(fits.join("·"), "은", "는")} 맞아요`] : []), ...misfits(size)];
  return [
    ...(known.length > 0 ? [`${size.sizeLabel} 사이즈 · ${known.join(", ")}.`] : []),
    `${blank.join(", ")}는 상품에 적혀 있지 않아요. ${ASK_SELLER}`,
  ];
}

function describe(result: ProductSizeVerdict, item: Item, dog: Dog, selectedSizeId?: string, needsCheck = false): SizeVerdictText {
  const find = (sizeId: string | null) => result.sizes.find((size) => size.sizeId === sizeId);

  const selected = selectedSizeId ? find(selectedSizeId) : undefined;
  const recommended = selected?.verdict === "fit" ? selected : find(result.recommendedSizeId);
  const body = item.sizeMeasureType === "body";
  if (result.verdict === "fit" && recommended) {
    const fitDetail = (size: SizeVerdict) => body ? bodyRangeReason(size) : slacks(size);
    const lines = [`${dog.name} 치수로 추천한 사이즈예요.`, fitDetail(recommended)];
    const reason = whyNotForSale(item, recommended.sizeId);
    if (reason) {
      const others = result.sizes.filter(
        (size) => size.verdict === "fit" && size !== recommended && !whyNotForSale(item, size.sizeId),
      );
      lines.push(`${recommended.sizeLabel} 사이즈는 ${reason}.`);
      lines.push(...others.map((size) => `${size.sizeLabel} 사이즈도 맞아요. ${fitDetail(size)}`));
    }
    const title = needsCheck
      ? `${dog.name}에게 ${recommended.sizeLabel} 사이즈 치수는 맞아요`
      : `${dog.name}에게 ${recommended.sizeLabel} 사이즈를 추천해요`;
    return { badge: "맞음", title, lines, missing: [] };
  }

  if (body && result.verdict === "unfit") {
    return {
      badge: "안 맞음", title: `${dog.name}에게 맞는 사이즈가 없어요`,
      lines: ["판매자 권장 범위에 맞는 사이즈가 없어요."], missing: [],
    };
  }

  const closest = find(result.closestSizeId);
  if (closest && result.verdict !== "unknown") {
    const ambiguous = result.verdict === "ambiguous";
    return {
      badge: ambiguous ? "애매" : "안 맞음",
      title: ambiguous ? `${dog.name}에게 맞는지 애매해요` : `${dog.name}에게 맞는 사이즈가 없어요`,
      lines: [`그나마 가까운 ${closest.sizeLabel} 사이즈 · ${misfits(closest).join(", ")}.`, "그래서 사이즈를 추천하지 않았어요."],
      missing: [],
    };
  }

  // 범위가 겹쳐 둘 이상 맞으면 서버가 하나를 고르지 않는다
  const fits = result.sizes.filter(({ verdict }) => verdict === "fit").map(({ sizeLabel }) => sizeLabel);
  if (body && result.verdict === "unknown" && fits.length > 1) {
    return {
      badge: "확인",
      title: `${dog.name}에게 맞는 사이즈가 여러 개예요`,
      lines: [`${fits.join(", ")} 사이즈가 모두 맞아요. 판매자 안내를 보고 골라 주세요.`],
      missing: [],
    };
  }

  const comparable = result.sizes.length > 0 && (item.sizeMeasureType === "garment" || isBodyRange(item));
  // 상품에 없는 치수는 아이 치수를 넣어도 비교할 수 없으니 넣어 달라고 하지 않는다.
  const missing = comparable ? PARTS.filter(({ cm, minCm }) =>
    dog[cm] === null && item.sizes.some((size) => size[cm] != null && (!body || size[minCm] != null)),
  ) : [];
  const estimate = sizeEstimateText(result);
  if (estimate) return { badge: "예상", title: `${dog.name}의 ${estimate.size}`, lines: [`${estimate.reason}.`, `${estimate.hint}.`], missing };
  return {
    badge: "모름",
    title: `${dog.name}에게 맞는지 아직 몰라요`,
    lines: unknownLines(result, item, missing),
    missing,
  };
}

/** 판정은 서버가 한다. 여기서는 결과를 글로 바꾸기만 한다. */
export function sizeVerdictText(result: ProductSizeVerdict, item: Item, dog: Dog, selectedSizeId?: string, needsCheck = false): SizeVerdictText {
  const text = describe(result, item, dog, selectedSizeId, needsCheck);
  // 신축성은 가슴 기준에만 쓰므로, 가슴을 비교한 결과를 보여 줄 때만 알린다.
  const usedChest = text.missing.length === 0 && result.sizes.some(({ chest }) => chest.slackCm !== null);
  return item.isStretchy === null && usedChest ? { ...text, lines: [...text.lines, NOT_STRETCHY] } : text;
}
