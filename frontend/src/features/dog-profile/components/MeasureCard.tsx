import type { DogProfileForm, FormErrors, SetField } from "../types";
import { Card, ErrorText } from "@/components/Card";
import { TextField } from "@/components/TextField";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField; isNew?: boolean };

// 옷이 맞는지 볼 때 가장 중요한 가슴둘레부터 묻는다.
export const measureFields = [
  { key: "chestCm", label: "가슴둘레", unit: "cm", hint: "앞다리 바로 뒤, 가장 굵은 곳" },
  { key: "neckCm", label: "목둘레", unit: "cm", hint: "목줄이 닿는 곳" },
  { key: "backCm", label: "등 길이", unit: "cm", hint: "목 아래부터 꼬리 시작점까지" },
  { key: "weightKg", label: "몸무게", unit: "kg", hint: "예: 4.2" },
] as const;

export function MeasureCard({ form, errors, setField, isNew = false }: Props) {
  return (
    <Card title="치수와 몸무게">
      <p className="-mt-2 mb-3 text-[13px] text-(--sub)">옷과 하네스 사이즈를 볼 때 써요. {isNew ? "몸무게는 꼭 넣고, 치수는 모르면 비워 두세요." : "모르는 곳은 비워 두세요."}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        {measureFields.map(({ key, label, unit, hint }) => {
          const isRequired = isNew && key === "weightKg";
          return (
            <div key={key} className="min-w-0">
              <TextField id={key} label={isRequired ? `${label} (필수)` : label} unit={unit} placeholder={isRequired ? "꼭 넣어 주세요" : "모름"} value={form[key]} error={errors[key]} onChange={(value) => setField(key, value)} />
              <p className="mt-1.5 text-xs text-(--sub)">{hint}</p>
            </div>
          );
        })}
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        {measureFields.map(({ key }) => (
          <ErrorText key={key} id={`${key}-error`}>{errors[key]}</ErrorText>
        ))}
      </div>
    </Card>
  );
}
