import { useId, useState } from "react";
import { ErrorText } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { useConfirm } from "@/components/useConfirm";
import { hugeNumbers } from "@/entities/pet/numberFields";
import { toDateString } from "@/lib/date";
import type { Measurement, MeasureKind } from "./changesApi";
import { measureOf } from "./changeText";
import { checkMeasure } from "./checkMeasure";

const HINTS: Record<MeasureKind, string> = {
  neck_cm: "목줄이 닿는 곳",
  chest_cm: "앞다리 바로 뒤, 가장 굵은 곳",
  back_cm: "목 아래부터 꼬리 시작점까지",
  weight_kg: "예: 4.2",
};

type Props = {
  kind: MeasureKind;
  start?: { value: number; happenedOn: string | null };
  isBusy: boolean;
  onSubmit: (measurement: Measurement) => void;
  onCancel?: () => void;
};

/** 보호자가 직접 잰 값과 잰 날짜를 받는다. */
export function MeasureForm({ kind, start, isBusy, onSubmit, onCancel }: Props) {
  const id = useId();
  const today = toDateString(new Date());
  const { key, label, unit } = measureOf(kind);
  const [value, setValue] = useState(start ? String(start.value) : "");
  const [date, setDate] = useState(start?.happenedOn ?? today);
  const [errors, setErrors] = useState<ReturnType<typeof checkMeasure>>({});
  const { confirm, dialog } = useConfirm();

  async function submit() {
    const found = checkMeasure(value, date, today, label);
    setErrors(found);
    if (found.value || found.date) return;
    const number = Number(value);
    const [huge] = hugeNumbers({ [key]: number }, null);
    if (huge && !(await confirm(`${huge}가 맞나요?`, "맞아요", { cancelLabel: "다시 볼게요" }))) return;
    onSubmit({ kind, value: number, happenedOn: date, quote: `직접 입력: ${label} ${number}${unit}` });
  }

  return (
    <form
      noValidate
      // TextField가 쓰는 색은 ShopLayout 안에만 있어 여기서 팀 공통 색으로 맞춘다
      className="[--field:white] [--line:var(--surface-border)] [--sub:var(--foreground-muted)]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <TextField id={`${id}-value`} label={label} unit={unit} value={value} error={errors.value} onChange={setValue} />
        <TextField id={`${id}-date`} label="잰 날짜" type="date" max={today} value={date} error={errors.date} onChange={setDate} />
      </div>
      <p className="mt-1.5 text-[13px] text-foreground-muted">{HINTS[kind]}</p>
      <div className="mt-1.5 space-y-1 empty:hidden">
        <ErrorText id={`${id}-value-error`}>{errors.value}</ErrorText>
        <ErrorText id={`${id}-date-error`}>{errors.date}</ErrorText>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={isBusy} className="min-h-11 rounded-full bg-brand px-5 text-[14px] font-bold text-white hover:bg-brand-hover disabled:opacity-60">
          이 값으로 볼게요
        </button>
        {onCancel && (
          <button type="button" disabled={isBusy} onClick={onCancel} className="min-h-11 rounded-full px-4 text-[14px] font-bold text-brand hover:bg-surface-muted">
            취소
          </button>
        )}
      </div>
      {dialog}
    </form>
  );
}
