import type { FitMark } from "@/components/dog-3d/AnimatedDogViewer";
import type { MemberDog } from "@/entities/pet/memberDog";
import type { SizeVerdict } from "@/entities/product/sizeVerdict";

const PARTS = [
  { part: "neck", cm: "neckCm", label: "목", small: "작음" },
  { part: "chest", cm: "chestCm", label: "가슴", small: "작음" },
  { part: "back", cm: "backCm", label: "등", small: "짧음" },
] as const;

/** 라벨과 선의 색. 옷도 이 색으로 칠한다. */
const COLORS = { tight: "#c8372d", loose: "#2f6fd0", fit: "#2d5a43" };

const LONG = 4; // 이름이 이보다 길면 라벨이 강아지 창을 넘친다

/** 옷 위에 붙일 부위 하나의 표시 */
export type FitLabel = FitMark & { color: string; title: string; sub: string | null };

/** 판정을 부위마다의 표시로 바꾼다. 맞는 부위는 라벨만 달고 옷은 칠하지 않는다. 비교하지 못한 부위는 뺀다. */
export function fitLabels(size: SizeVerdict, dog: Pick<MemberDog, "name" | "neckCm" | "chestCm" | "backCm">): FitLabel[] {
  return PARTS.flatMap(({ part, cm, label, small }): FitLabel[] => {
    const { verdict, slackCm } = size[part];
    const body = dog[cm];
    if (verdict === "unknown" || slackCm === null || body === null) return [];
    if (verdict === "fit") {
      // 목까지 늘 붙이면 라벨이 강아지를 가린다. 목은 문제가 있을 때만 알린다.
      if (part === "neck") return [];
      return [{ part, paint: null, color: COLORS.fit, title: `${label} 딱 맞음`, sub: slackCm > 0 ? `여유 ${slackCm}cm` : null }];
    }
    // 여유 5cm까지는 남아서 걸리는 일이 없다(sizeVerdictText.ts의 misfit과 같다).
    const color = slackCm <= 5 ? COLORS.tight : COLORS.loose;
    const title = slackCm < 0 ? `${label} ${-slackCm}cm ${small}` : slackCm <= 5 ? `${label} 조금 낌` : `${label} ${slackCm}cm 남음`;
    const cloth = Math.round((body + slackCm) * 10) / 10;
    return [{ part, paint: color, color, title, sub: `${dog.name.length > LONG ? "몸" : dog.name} ${body} · 옷 ${cloth}cm` }];
  });
}
