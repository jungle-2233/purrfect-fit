import { Card } from "@/components/Card";
import { closestSize, describeMisfit, labelOf, PARTS, slackOf } from "../fit";
import type { Measures, ProductSize, Verdict } from "../types";

type Props = { sizes: ProductSize[]; dog: Measures; verdict: Verdict; selected: ProductSize | undefined };

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value}cm`;
}

export function SizeSummary({ sizes, dog, verdict, selected }: Props) {
  const recommended = verdict.status === "fit" ? verdict.size : undefined;
  const shown = selected ?? recommended ?? closestSize(sizes, dog);
  const slacks = shown
    ? PARTS.flatMap(({ key, label }) => {
        const slack = slackOf(shown, dog, key);
        return slack === null ? [] : [`${label} ${signed(slack)}`];
      })
    : [];

  let note: string | null = null;
  if (verdict.status === "unknownDog") {
    note = slacks.length
      ? `${verdict.missing.map(labelOf).join(", ")}은 아직 비교하지 못했어요`
      : "치수를 넣으면 바로 비교해요";
  } else if (shown && shown === recommended) {
    const smaller = sizes[sizes.indexOf(shown) - 1];
    note = smaller ? describeMisfit(smaller, dog) : null;
  } else if (shown) {
    note = describeMisfit(shown, dog);
  }

  return (
    <Card title="추천 사이즈">
      <div className="text-[13px] leading-[21px] text-(--sub)">
        <p className="mb-1 text-sm font-bold text-(--brand)">
          {recommended?.name ?? (verdict.status === "unfit" ? "맞는 사이즈 없음" : "모름")}
        </p>
        <p>{shown && slacks.length ? `${shown.name} 여유 · ${slacks.join(" · ")}` : "아직 비교한 치수가 없어요"}</p>
        {note && <p>{note}</p>}
      </div>
    </Card>
  );
}
