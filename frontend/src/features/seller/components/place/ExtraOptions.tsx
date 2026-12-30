import { Card } from "@/components/Card";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import { BREEDS } from "@/entities/pet/breeds";
import { EMPTY_EXTRA, type ExtraForm, type ExtraWhen } from "../../serviceForm";
import { Chip, InputField, plainButton, SelectField, textButton } from "./fields";

const WHENS: { value: ExtraWhen; label: string; detail: string }[] = [
  { value: "guardian", label: "보호자가 고를 때", detail: "보호자가 예약할 때 고르면 금액에 더해요." },
  { value: "double_coat", label: "이중모 견종", detail: "포메라니안, 시바견, 웰시코기, 골든 리트리버, 진돗개면 자동으로 더해요." },
  { value: "breed", label: "고른 견종", detail: "아래에서 고른 견종이면 자동으로 더해요." },
  { value: "date_range", label: "정한 날짜", detail: "성수기나 명절처럼 정한 날짜에 자동으로 더해요." },
  { value: "onsite", label: "현장에서 확인", detail: "금액에 더하지 않고 '추가될 수 있어요'라고 안내해요." },
];

type Props = { extras: ExtraForm[]; isGrooming: boolean; onChange: (extras: ExtraForm[]) => void };

export function ExtraOptions({ extras, isGrooming, onChange }: Props) {
  return (
    <Card title="추가금">
      <ul className="grid gap-4">
        {extras.map((extra, index) => (
          <li key={index} className="rounded-xl border border-(--line) p-4">
            <ExtraRow
              extra={extra}
              isGrooming={isGrooming}
              onChange={(values) => onChange(extras.map((one, at) => (at === index ? { ...one, ...values } : one)))}
              onRemove={() => onChange(extras.filter((_, at) => at !== index))}
            />
          </li>
        ))}
      </ul>
      <div className={extras.length > 0 ? "mt-4" : ""}>
        <button type="button" className={plainButton} onClick={() => onChange([...extras, EMPTY_EXTRA])}>+ 추가금 넣기</button>
      </div>
    </Card>
  );
}

type RowProps = { extra: ExtraForm; isGrooming: boolean; onChange: (values: Partial<ExtraForm>) => void; onRemove: () => void };

function ExtraRow({ extra, isGrooming, onChange, onRemove }: RowProps) {
  // 시간당은 몇 시간인지 예약할 때 알 수 없어 현장 확인에만 있다
  const amountType = extra.when !== "onsite" && extra.amountType === "hourly" ? "fixed" : extra.amountType;
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <InputField label="이름" placeholder={isGrooming ? "예: 가위컷" : "예: 단독 케어"} value={extra.name} maxLength={30} onChange={(event) => onChange({ name: event.target.value })} />
        <SelectField label="언제 받나요?" value={extra.when} onChange={(event) => onChange({ when: event.target.value as ExtraWhen })}>
          {WHENS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
      </div>
      <p className="text-xs text-(--sub)">{WHENS.find(({ value }) => value === extra.when)?.detail}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <SelectField label="금액 단위" value={amountType} onChange={(event) => onChange({ amountType: event.target.value as ExtraForm["amountType"] })}>
          <option value="fixed">원</option>
          <option value="percent">기본 요금의 %</option>
          {extra.when === "onsite" && <option value="hourly">시간당 원</option>}
        </SelectField>
        <InputField label="추가금" unit={amountType === "percent" ? "%" : "원"} value={extra.amount} onChange={(event) => onChange({ amount: event.target.value })} />
        {isGrooming && <InputField label="더 걸리는 시간 (없으면 비워요)" unit="분" value={extra.minutes} onChange={(event) => onChange({ minutes: event.target.value })} />}
      </div>
      {extra.when === "breed" && (
        <div role="group" aria-label="추가금을 받을 견종" className="flex flex-wrap gap-1.5">
          {BREEDS.map(({ code, name }) => {
            const isOn = extra.breedCodes.includes(code);
            return (
              <Chip key={code} isOn={isOn} onClick={() => onChange({ breedCodes: isOn ? extra.breedCodes.filter((one) => one !== code) : [...extra.breedCodes, code] })}>
                {name}
              </Chip>
            );
          })}
        </div>
      )}
      {extra.when === "date_range" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <InputField label="첫날" type="date" value={extra.startsOn} onChange={(event) => onChange({ startsOn: event.target.value })} />
          <InputField label="마지막 날" type="date" min={extra.startsOn} value={extra.endsOn} onChange={(event) => onChange({ endsOn: event.target.value })} />
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        {!isGrooming && amountType === "fixed" ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold">
            <RoundCheckbox checked={extra.isPerNight} onChange={(event) => onChange({ isPerNight: event.target.checked })} />
            1박마다 받기
          </label>
        ) : <span />}
        <button type="button" aria-label={`${extra.name || "이 추가금"} 지우기`} className={textButton} onClick={onRemove}>지우기</button>
      </div>
    </div>
  );
}
