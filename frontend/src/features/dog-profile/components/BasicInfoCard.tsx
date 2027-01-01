import { BREEDS } from "@/entities/pet/breeds";
import { toDateString } from "@/lib/date";
import type { DogProfileForm, FormErrors, SetField } from "../types";
import { Card, ErrorText } from "@/components/Card";
import { SegmentedControl } from "@/components/SegmentedControl";
import { TextField } from "@/components/TextField";
import { genderOptions, neuterStatusOptions } from "../basicInfoOptions";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField; isNew?: boolean };

export function BasicInfoCard({ form, errors, setField, isNew = false }: Props) {
  return (
    <Card title="기본 정보">
      <p className="-mt-2 mb-3 text-[13px] text-(--sub)">{isNew ? "이름은 꼭 넣고, 나머지는 모르면 비워 두세요." : "이름만 넣어도 저장할 수 있어요."}</p>
      <div className="grid grid-cols-2 gap-3">
        <TextField id="name" label="이름 (필수)" placeholder="이름을 입력해 주세요" value={form.name} error={errors.name} onChange={(value) => setField("name", value)} />
        <BreedSelect value={form.breed} onChange={(value) => setField("breed", value)} />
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
          <TextField id="age" label="나이 (대략)" unit={form.ageUnit === "month" ? "개월" : "살"} placeholder={form.ageUnit === "month" ? "예: 6" : "예: 3"} value={form.age} error={errors.age} onChange={(value) => setField("age", value)} />
        )}
        {form.ageMode === "age" && (
          <div className="self-end">
            <SegmentedControl
              name="ageUnit"
              label="나이 단위"
              value={form.ageUnit}
              onChange={(value) => setField("ageUnit", value)}
              options={[
                { value: "year", label: "살" },
                { value: "month", label: "개월" },
              ]}
            />
          </div>
        )}
        {!isNew && (
          <>
            <div className="col-span-2 min-w-0">
              <p aria-hidden className="mb-1.5 text-xs text-(--sub)">성별</p>
              <SegmentedControl
                name="gender"
                label="성별"
                value={form.gender}
                options={genderOptions}
                onChange={(value) => setField("gender", value)}
              />
            </div>
            <div className="col-span-2 min-w-0">
              <p aria-hidden className="mb-1.5 text-xs text-(--sub)">중성화 여부</p>
              <SegmentedControl
                name="neuterStatus"
                label="중성화 여부"
                value={form.neuterStatus}
                options={neuterStatusOptions}
                onChange={(value) => setField("neuterStatus", value)}
              />
            </div>
          </>
        )}
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        <ErrorText id="name-error">{errors.name}</ErrorText>
        <ErrorText id="birthDate-error">{form.ageMode === "birthDate" ? errors.birthDate : undefined}</ErrorText>
        <ErrorText id="age-error">{form.ageMode === "age" ? errors.age : undefined}</ErrorText>
      </div>
    </Card>
  );
}

function BreedSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const isListed = value === "" || BREEDS.some(({ code }) => code === value);
  return (
    <div className="min-w-0">
      <label htmlFor="breed" className="mb-1.5 block text-xs text-(--sub)">견종</label>
      <select
        id="breed"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-[38px] w-full cursor-pointer rounded-[10px] border border-(--line) bg-(--field) px-3 text-sm font-bold focus:outline-2 focus:outline-(--brand)"
      >
        <option value="">모름</option>
        {BREEDS.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        {!isListed && <option value={value}>{value}</option>}
      </select>
    </div>
  );
}
