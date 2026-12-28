import { ErrorText } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { inputId, useMissingMeasures } from "../hooks/useMissingMeasures";
import type { MeasurePart } from "@/entities/product/sizeVerdictText";

const HINTS: Record<MeasurePart["cm"], string> = {
  neckCm: "목줄이 닿는 곳",
  chestCm: "앞다리 바로 뒤, 가장 굵은 곳",
  backCm: "목 아래부터 꼬리 시작점까지",
};

/** 판정에 빠진 아이 치수만 받는다. 모르는 칸은 비워 두면 '모름'으로 남는다. */
export function MissingMeasureForm({ parts, onSaved }: { parts: MeasurePart[]; onSaved: () => void }) {
  const { inputs, errors, saveError, saving, setInput, save, dialog } = useMissingMeasures(parts, onSaved);
  return (
    <form
      noValidate
      // TextField가 쓰는 색은 ShopLayout 안에만 있어 여기서 팀 공통 색으로 맞춘다.
      className="mt-3 [--field:white] [--line:var(--surface-border)] [--sub:var(--foreground-muted)]"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {parts.map(({ cm, full }) => (
          <div key={cm} className="min-w-0">
            <TextField id={inputId(cm)} label={full} unit="cm" placeholder="모름" value={inputs[cm] ?? ""} error={errors[cm]} onChange={(value) => setInput(cm, value)} />
            <p className="mt-1 text-xs text-foreground-muted">{HINTS[cm]}</p>
          </div>
        ))}
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        {parts.map(({ cm }) => <ErrorText key={cm} id={`${inputId(cm)}-error`}>{errors[cm]}</ErrorText>)}
        <ErrorText id="missing-save-error">{saveError}</ErrorText>
      </div>
      <button type="submit" disabled={saving} className="mt-3 rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
        {saving ? "저장하는 중" : "저장하고 맞는지 보기"}
      </button>
      <p className="mt-1.5 text-xs text-foreground-muted">아이 프로필에도 저장돼요.</p>
      {dialog}
    </form>
  );
}
