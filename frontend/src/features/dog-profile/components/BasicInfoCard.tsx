import { toDateString } from "../profileForm";
import type { DogProfileForm, FormErrors, SetField } from "../types";
import { Card, ErrorText } from "@/components/Card";
import { SegmentedControl } from "./SegmentedControl";
import { TextField } from "@/components/TextField";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField };

export function BasicInfoCard({ form, errors, setField }: Props) {
  return (
    <Card title="기본 정보">
      <div className="grid grid-cols-2 gap-3">
        <TextField id="name" label="이름" placeholder="이름을 입력해 주세요" value={form.name} error={errors.name} onChange={(value) => setField("name", value)} />
        <TextField id="breed" label="견종" placeholder="예: 말티즈" value={form.breed} onChange={(value) => setField("breed", value)} />
        <div className="col-span-2">
          <p aria-hidden className="mb-1.5 text-xs text-(--sub)">생일 또는 나이</p>
          <SegmentedControl
            name="ageMode"
            label="생일 또는 나이"
            value={form.ageMode}
            onChange={(value) => setField("ageMode", value)}
            options={[
              { value: "birthDate", label: "생일을 알아요" },
              { value: "age", label: "나이만 알아요" },
            ]}
          />
        </div>
        {form.ageMode === "birthDate" ? (
          <TextField id="birthDate" label="생일" type="date" max={toDateString(new Date())} value={form.birthDate} error={errors.birthDate} onChange={(value) => setField("birthDate", value)} />
        ) : (
          <TextField id="age" label="나이 (대략)" unit="살" placeholder="예: 3" value={form.age} error={errors.age} onChange={(value) => setField("age", value)} />
        )}
        <TextField id="weightKg" label="몸무게" unit="kg" placeholder="예: 4.2" value={form.weightKg} error={errors.weightKg} onChange={(value) => setField("weightKg", value)} />
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        <ErrorText id="name-error">{errors.name}</ErrorText>
        <ErrorText id="birthDate-error">{form.ageMode === "birthDate" ? errors.birthDate : undefined}</ErrorText>
        <ErrorText id="age-error">{form.ageMode === "age" ? errors.age : undefined}</ErrorText>
        <ErrorText id="weightKg-error">{errors.weightKg}</ErrorText>
      </div>
    </Card>
  );
}
