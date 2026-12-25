import type { IngredientRow } from "../types";

const marks = {
  none: { text: "해당 없음", style: "bg-safe-soft text-safe" },
  has: { text: "포함", style: "bg-danger text-white" },
  check: { text: "미확인", style: "bg-warn text-white" },
  unknown: { text: "모름", style: "bg-foreground-muted text-white" },
};

export function IngredientTable({ rows, dogName, note }: { rows: IngredientRow[]; dogName: string; note: string }) {
  return (
    <section aria-labelledby="ingredient-table" className="rounded-xl border border-surface-border bg-white p-6">
      <h3 id="ingredient-table" className="mb-2 font-bold">원료별 확인 (예시 원료)</h3>
      <table aria-labelledby="ingredient-table" className="w-full text-left text-[13px]">
        <thead className="text-xs text-foreground-muted">
          <tr>
            <th scope="col" className="w-2/5 py-1.5 font-normal">상품에 적힌 이름</th>
            <th scope="col" className="py-1.5 font-normal">우리가 읽은 원료</th>
            <th scope="col" className="py-1.5 text-right font-normal">{dogName}에게</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ raw, readAs, mark }, index) => (
            <tr key={`${index}-${raw}`} className={`border-t border-surface-border ${mark === "has" || mark === "check" ? "font-bold" : ""}`}>
              <td className="py-1.5 pr-3 break-words">{raw}</td>
              <td className="py-1.5 pr-3 break-words">{readAs ?? "확인하지 못함"}</td>
              <td className="py-1.5 text-right">
                <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${marks[mark].style}`}>{marks[mark].text}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-xs text-foreground-muted">{note}</p>
    </section>
  );
}
