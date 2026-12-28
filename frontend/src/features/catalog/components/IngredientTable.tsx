import type { ReadIngredient } from "../ingredientNames";
import type { SnackVerdict } from "@/entities/product/snackVerdict";

const marks = {
  safe: { text: "해당 없음", style: "bg-safe-soft text-safe" },
  has: { text: "포함", style: "bg-danger text-white" },
  unknown: { text: "확인 필요", style: "bg-warn text-white" },
  none: { text: "모름", style: "bg-foreground-muted text-white" },
};

/** verdicts에 없는 원료는 아이를 몰라 판정하지 않은 것이라 "모름"으로 보여 준다. */
export function IngredientTable({ rows, verdicts, dogName, note }: {
  rows: ReadIngredient[];
  verdicts: Map<string, SnackVerdict>;
  dogName: string;
  note: string;
}) {
  return (
    <section aria-labelledby="ingredient-table" className="rounded-xl border border-surface-border bg-white p-6">
      <h4 id="ingredient-table" className="mb-2 font-bold">원료별 확인</h4>
      {rows.length === 0 ? <p className="text-[13px]">확인할 수 있는 원료가 없어요. 판매자에게 확인해 주세요.</p> : (
        <table aria-labelledby="ingredient-table" className="w-full text-left text-[13px]">
          <thead className="text-xs text-foreground-muted">
            <tr>
              <th scope="col" className="w-2/5 py-1.5 font-normal">상품에 적힌 이름</th>
              <th scope="col" className="py-1.5 font-normal">우리가 읽은 원료</th>
              <th scope="col" className="py-1.5 text-right font-normal">{dogName}에게</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ rawName, readAs }) => {
              const mark = verdicts.get(rawName) ?? "none";
              return (
                <tr key={rawName} className={`border-t border-surface-border ${mark === "has" || mark === "unknown" ? "font-bold" : ""}`}>
                  <td className="py-1.5 pr-3 break-words">{rawName}</td>
                  <td className="py-1.5 pr-3 break-words">{readAs ?? "확인하지 못함"}</td>
                  <td className="py-1.5 text-right">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${marks[mark].style}`}>{marks[mark].text}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="mt-4 text-xs text-foreground-muted">{note}</p>
    </section>
  );
}
