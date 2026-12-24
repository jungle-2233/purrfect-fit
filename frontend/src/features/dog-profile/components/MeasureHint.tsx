import { focusField } from "../focusField";
import type { DogProfileForm } from "../types";

// 옷이 맞는지 볼 때 가장 중요한 가슴둘레부터 묻는다.
const parts = [
  { key: "chestCm", label: "가슴둘레" },
  { key: "neckCm", label: "목둘레" },
  { key: "backCm", label: "등 길이" },
] as const;

export function MeasureHint({ form }: { form: DogProfileForm }) {
  const missing = parts.filter(({ key }) => !form[key].trim());
  if (missing.length === 0) return null;
  const isLast = missing.length === 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-(--notice) px-5 py-4 text-sm text-(--brand)">
      <p>
        {`${isLast ? `${missing[0].label}만` : "치수를"} 넣으면 ${form.name.trim() || "우리 아이"}에게 맞는 사이즈를 알려 드려요.`}
      </p>
      <button type="button" onClick={() => focusField(missing[0].key)} className="cursor-pointer font-bold">
        {isLast ? missing[0].label : "치수"} 넣기 ›
      </button>
    </div>
  );
}
