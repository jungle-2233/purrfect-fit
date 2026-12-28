import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import type { ClothItem, ClothSize } from "@/components/dog-3d/clothItem";

// shortcut: 개발용 "테스트용 옷" 칸(dress-test)이 추천 사이즈를 고르는 임시 기준이다. 여유 0~5cm면 맞는 것으로 본다.
// 상품의 "입혀보기"(try-on)는 사이즈 판정 API를 따르고, 이 파일에서는 sizeOrDefault만 쓴다.
const MAX_SLACK = 5;

const PARTS = {
  chestCm: { short: "가슴", full: "가슴둘레" },
  neckCm: { short: "목", full: "목둘레" },
  backCm: { short: "등", full: "등 길이" },
} as const;

type Part = keyof typeof PARTS;
type FitItem = Pick<ClothItem, "sizes" | "material">;

export type SizePick = {
  sizeLabel: string;
  /** false면 맞는 사이즈가 없어서 기준에서 가장 덜 벗어난 사이즈다. */
  fits: boolean;
};

export type FitNote = {
  pick: SizePick | null;
  /** 고른 사이즈의 여유. 예: "가슴 3cm 여유 · 목 2cm 작아요" */
  slack: string;
  /** 추천하지 못했거나, 맞는 사이즈가 없거나, 모르는 치수가 있을 때의 설명 */
  reasons: string[];
};

/** 추천에 쓰는 부위. 가슴 치수가 없는 옷(판초)은 목과 등으로 본다. */
function partsOf(item: FitItem): Part[] {
  return item.sizes.every((size) => size.chestCm === null) ? ["backCm", "neckCm"] : ["chestCm", "neckCm"];
}

/** 옷이 강아지보다 몇 cm 큰지. 한쪽이라도 모르면 null */
function slackOf(size: ClothSize, dog: DogSize, part: Part): number | null {
  const [cloth, body] = [size[part], dog[part]];
  return cloth === null || body === null ? null : Math.round((cloth - body) * 10) / 10;
}

/** 기준(여유 0~5cm)에서 벗어난 거리(cm). 조이는 끈이 있는 옷은 목이 커도 맞는다. */
function missOf(item: FitItem, part: Part, slack: number): number {
  if (slack < 0) return -slack;
  return part === "neckCm" && item.material?.adjustable ? 0 : Math.max(0, slack - MAX_SLACK);
}

function worstPart(item: FitItem, size: ClothSize, dog: DogSize, parts: Part[]) {
  return parts
    .map((part) => {
      const slack = slackOf(size, dog, part) ?? 0;
      return { part, slack, miss: missOf(item, part, slack) };
    })
    .reduce((worst, next) => (next.miss > worst.miss ? next : worst));
}

/** 추천에 쓸 수 있는 부위. 가슴으로 고르는 옷인데 가슴을 모르면 비어 있다. */
function knownParts(item: FitItem, dog: DogSize): Part[] {
  const parts = partsOf(item);
  if (parts[0] === "chestCm" && dog.chestCm === null) return [];
  return parts.filter((part) => dog[part] !== null);
}

/** 맞는 사이즈 가운데 가장 작은 것, 없으면 기준에서 가장 덜 벗어난 것. 사이즈표는 작은 것부터 적혀 있다. */
export function pickSize(item: FitItem, dog: DogSize): SizePick | null {
  const parts = knownParts(item, dog);
  if (!parts.length) return null;
  const [best] = item.sizes
    .map(({ sizeLabel }, order) => ({ sizeLabel, order, miss: worstPart(item, item.sizes[order], dog, parts).miss }))
    .sort((a, b) => a.miss - b.miss || a.order - b.order);
  return best ? { sizeLabel: best.sizeLabel, fits: best.miss === 0 } : null;
}

const FIRST_SIZE = "M"; // 고를 근거가 없을 때 처음 입히는 사이즈

/** 옷에 그 사이즈가 있으면 그대로, 없거나 모르면 M. M도 없으면 첫 사이즈 */
export function sizeOrDefault({ sizes }: Pick<ClothItem, "sizes">, sizeLabel: string | undefined): string {
  const has = (label: string | undefined) => sizes.find((size) => size.sizeLabel === label);
  return (has(sizeLabel) ?? has(FIRST_SIZE) ?? sizes[0]).sizeLabel;
}

/** 처음 입힐 사이즈. 강아지 치수에 가장 가까운 것이고, 치수를 모르면 M이다. */
export function startSize(item: FitItem, dog: DogSize | null): string {
  const pick = dog && pickSize(item, dog);
  return sizeOrDefault(item, pick?.sizeLabel);
}

function describeSlack(size: ClothSize, dog: DogSize): string {
  return (Object.keys(PARTS) as Part[])
    .flatMap((part) => {
      const slack = slackOf(size, dog, part);
      if (slack === null) return [];
      const amount = slack === 0 ? "딱 맞아요" : slack > 0 ? `${slack}cm 여유` : `${-slack}cm 작아요`;
      return [`${PARTS[part].short} ${amount}`];
    })
    .join(" · ");
}

function describeReasons(item: FitItem, dog: DogSize, pick: SizePick | null): string[] {
  const parts = partsOf(item);
  const unknown = parts.filter((part) => dog[part] === null).map((part) => PARTS[part].full);
  if (!pick) {
    const missing = parts[0] === "chestCm" ? PARTS.chestCm.full : unknown.join(", ");
    return [`${missing}를 몰라 추천하지 못해요`];
  }
  const known = knownParts(item, dog);
  const reasons: string[] = [];
  const size = item.sizes.find(({ sizeLabel }) => sizeLabel === pick.sizeLabel);
  if (!pick.fits && size) {
    const { part, slack } = worstPart(item, size, dog, known);
    const gap = slack < 0 ? `${-slack}cm 작아요` : `${slack}cm 남아요`;
    reasons.push(`딱 맞는 사이즈가 없어요. ${pick.sizeLabel}도 ${PARTS[part].short}이 ${gap}`);
  }
  if (unknown.length) {
    const compared = known.map((part) => (part === "backCm" ? PARTS[part].full : PARTS[part].short)).join(", ");
    reasons.push(`${unknown.join(", ")}를 몰라 ${compared}만 비교했어요`);
  }
  return reasons;
}

/** 사이즈표와 강아지 치수(cm)만으로 추천 사이즈와 고른 사이즈의 여유를 정한다. 3D 모양은 보지 않는다. */
export function noteFit(item: FitItem, sizeLabel: string, dog: DogSize): FitNote {
  const pick = pickSize(item, dog);
  const size = item.sizes.find((candidate) => candidate.sizeLabel === sizeLabel);
  return { pick, slack: size ? describeSlack(size, dog) : "", reasons: describeReasons(item, dog, pick) };
}
