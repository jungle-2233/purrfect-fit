import { emptyRow, partName, partsOf, type Chest, type OptionRow } from "../../productForm";
import { InputField, plainButton, textButton } from "../place/fields";

const FIELDS = [
  { key: "label", label: "사이즈" },
  { key: "stock", label: "재고" },
] as const;

/** 옷이나 신발의 사이즈마다 재고와 치수를 적는 줄 */
export function OptionRows({ isShoes, chest, rows, onChange }: { isShoes: boolean; chest: Chest; rows: OptionRow[]; onChange: (rows: OptionRow[]) => void }) {
  const fields = [...FIELDS, ...partsOf(isShoes, chest).map((key) => ({ key, label: `${partName(key, chest)} cm` }))];
  return (
    <div className="grid gap-4">
      {rows.map((row, index) => (
        <div key={index} role="group" aria-label={`사이즈 ${index + 1}`} className={`grid grid-cols-2 items-end gap-2 border-b border-(--line) pb-4 ${fields.length === 4 ? "sm:grid-cols-[repeat(4,minmax(0,1fr))_auto]" : "sm:grid-cols-[repeat(5,minmax(0,1fr))_auto]"}`}>
          {fields.map(({ key, label }) => (
            <InputField key={key} label={label} value={row[key]} maxLength={20}
              onChange={(event) => onChange(rows.map((other, at) => (at === index ? { ...other, [key]: event.target.value } : other)))} />
          ))}
          <button type="button" aria-label={`사이즈 ${row.label || index + 1} 빼기`} disabled={rows.length === 1} className={`${textButton} disabled:cursor-default disabled:opacity-40`}
            onClick={() => onChange(rows.filter((_, at) => at !== index))}>
            빼기
          </button>
        </div>
      ))}
      {rows.length < 20 && (
        <button type="button" className={`${plainButton} justify-self-start`} onClick={() => onChange([...rows, emptyRow()])}>+ 사이즈 추가</button>
      )}
    </div>
  );
}
