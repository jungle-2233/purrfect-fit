import type { DogProfileForm, FormErrors, SetField } from "../types";
import { ErrorText } from "@/components/Card";
import { TextField } from "@/components/TextField";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField; isOpen: boolean };

const fields = [
  { key: "neckCm", label: "목둘레", unit: "cm", hint: "목줄이 닿는 곳" },
  { key: "chestCm", label: "가슴둘레", unit: "cm", hint: "앞다리 바로 뒤, 가장 굵은 곳" },
  { key: "backCm", label: "등 길이", unit: "cm", hint: "목 아래부터 꼬리 시작점까지" },
  { key: "weightKg", label: "몸무게", unit: "kg", hint: "예: 4.2" },
] as const;

export function MeasureCard({ form, errors, setField, isOpen }: Props) {
  const filled = fields.filter(({ key }) => form[key].trim()).length;

  return (
    <details open={isOpen} className="rounded-2xl border border-(--line) bg-white p-5">
      <summary className="cursor-pointer text-base font-bold">
        치수와 몸무게
        <span className="ml-2 text-[13px] font-normal text-(--sub)">{`${fields.length}개 중 ${filled}개 입력`}</span>
      </summary>
      <p className="mt-2 mb-4 text-[13px] text-(--sub)">옷과 하네스 사이즈를 볼 때 써요. 모르는 곳은 비워 두세요.</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
        {fields.map(({ key, label, unit, hint }) => (
          <div key={key} className="min-w-0">
            <TextField id={key} label={label} unit={unit} placeholder="모름" value={form[key]} error={errors[key]} onChange={(value) => setField(key, value)} />
            <p className="mt-1.5 text-xs text-(--sub)">{hint}</p>
          </div>
        ))}
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        {fields.map(({ key }) => (
          <ErrorText key={key} id={`${key}-error`}>{errors[key]}</ErrorText>
        ))}
      </div>
    </details>
  );
}
