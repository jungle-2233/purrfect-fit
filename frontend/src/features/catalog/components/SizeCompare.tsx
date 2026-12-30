"use client";

import type { PurchaseProduct } from "@/entities/product/api";
import type { SizeVerdict } from "@/entities/product/sizeVerdict";
import { sizeVerdictText } from "@/entities/product/sizeVerdictText";
import { useSizeVerdict } from "@/entities/product/useSizeVerdict";
import { useMemberDog } from "../hooks/useMemberDog";
import { sizeRows } from "../sizeRows";
import { MissingMeasureForm } from "./MissingMeasureForm";

const MEASURES = { garment: "옷 실측", body: "권장 몸 치수" };
const TITLE = "text-[28px] leading-[1.3] font-extrabold tracking-[-0.03em] md:text-[34px]";
const CELL = "px-1 py-4 first:rounded-l-[14px] last:rounded-r-[14px]";

function range(min: number | null, max: number | null) {
  if (max === null) return "—";
  return min === null ? max : `${min}~${max}`;
}

function verdictWord({ verdict, neck, chest, back }: SizeVerdict) {
  if (verdict === "fit") return "딱 맞아요";
  if (verdict === "ambiguous") return "애매해요";
  if (verdict === "unknown") return "몰라요";
  if ([neck, chest, back].every(({ slackCm }) => slackCm === null)) return "안 맞아요"; // 몸 치수 범위와 견준 것은 얼마나 벗어났는지 모른다
  // 여유 5cm까지는 남아서 걸리는 일이 없다(sizeVerdictText.ts의 misfit과 같다).
  return [neck, chest, back].some((part) => part.verdict === "unfit" && part.slackCm !== null && part.slackCm <= 5) ? "작아요" : "커요";
}

/** 아이 치수와 옷 치수를 한 표에서 비교한다. 모르는 값은 "—"로 비워 두어, 어떤 옷이든 같은 모양으로 나온다. */
export function SizeCompare({ item }: { item: PurchaseProduct }) {
  const { profile } = useMemberDog();
  const dog = profile.status === "ready" ? profile.dog : null;
  const state = useSizeVerdict(dog, item.productId);
  const verdict = state.status === "ready" ? state.verdict : null;
  const dogName = dog?.name ?? "우리 아이";
  const rows = sizeRows(item);
  const hasMeasures = item.sizes.length > 0;
  const missing = dog && verdict ? sizeVerdictText(verdict, item, dog).missing : [];
  const hasSleeve = item.sizes.some(({ sleeveCm }) => sleeveCm !== null);
  const hasWidth = item.sizes.some(({ widthCm }) => widthCm !== null);
  const heads = ["사이즈", "목둘레", "가슴둘레", "등길이", ...(hasSleeve ? ["소매"] : []), ...(hasWidth ? ["너비"] : []), `${dogName}한테`];

  return (
    <section aria-labelledby="size-compare" className="grid items-center gap-8 md:grid-cols-[2fr_3fr] md:gap-12">
      <div className="space-y-3 break-keep">
        <h2 id="size-compare" className={TITLE}>{dogName} 치수와<br />{dog && hasMeasures ? "비교했어요" : "비교해 보세요"}</h2>
        <p className="text-[15px] leading-[1.65] text-foreground-muted">
          {hasMeasures && item.sizeMeasureType ? `${MEASURES[item.sizeMeasureType]}이고, ` : ""}단위는 cm예요.
          {!hasMeasures && " 아직 등록된 옷 치수가 없어요. 사기 전에 판매자에게 확인해 주세요."}
          {hasMeasures && item.sizeMeasureType === "garment" && ` 옷이 ${dogName}보다 조금 커야 편해요.`}
        </p>
        {missing.length > 0 && <MissingMeasureForm parts={missing} onSaved={() => {}} />}
      </div>
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full border-separate border-spacing-y-1 text-center text-[14px] whitespace-nowrap tabular-nums md:text-[16px]">
          <thead><tr>{heads.map((head) => <th key={head} scope="col" className="px-1 py-2 text-[13px] font-medium text-foreground-muted">{head}</th>)}</tr></thead>
          <tbody>
            <tr className="font-bold [&>*]:bg-surface-muted">
              <th scope="row" className={CELL}>{dogName}</th>
              {[dog?.neckCm, dog?.chestCm, dog?.backCm].map((cm, index) => <td key={index} className={CELL}>{cm ?? "—"}</td>)}
              {hasSleeve && <td className={CELL} />}{hasWidth && <td className={CELL} />}<td className={CELL} />
            </tr>
            {rows.map((size) => {
              const judged = verdict?.sizes.find(({ sizeId }) => sizeId === size.sizeId);
              return (
                <tr key={size.sizeId} className={judged?.verdict === "fit" ? "font-bold text-safe [&>*]:bg-safe-soft" : "font-medium"}>
                  <th scope="row" className={`${CELL} font-bold`}>{size.sizeLabel}</th>
                  <td className={CELL}>{range(size.neckMinCm, size.neckCm)}</td>
                  <td className={CELL}>{range(size.chestMinCm, size.chestCm)}</td>
                  <td className={CELL}>{range(size.backMinCm, size.backCm)}</td>
                  {hasSleeve && <td className={CELL}>{size.sleeveCm ?? "—"}</td>}
                  {hasWidth && <td className={CELL}>{size.widthCm ?? "—"}</td>}
                  <td className={CELL}>{judged ? verdictWord(judged) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
