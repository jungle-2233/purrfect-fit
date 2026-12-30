import { useId, type ComponentProps, type ReactNode } from "react";

const BOX = "w-full min-w-0 rounded-[10px] border border-(--line) bg-(--field) px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-(--brand) placeholder:font-normal placeholder:text-(--sub)";

export const primaryButton = "inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-(--brand) px-5 text-sm font-bold text-white transition hover:bg-brand-hover disabled:cursor-default disabled:opacity-50";
export const plainButton = "inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-(--line) bg-white px-4 text-sm font-bold text-(--brand) transition hover:bg-(--field) disabled:cursor-default disabled:opacity-50";
export const textButton = "min-h-9 cursor-pointer rounded-lg px-2 text-xs font-bold text-(--sub) hover:bg-(--field) hover:text-(--danger)";

function Labeled({ label, hideLabel, children }: { label: string; hideLabel?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-xs text-(--sub)"}>{label}</label>
      {children(id)}
    </div>
  );
}

type FieldProps = { label: string; hideLabel?: boolean; unit?: string };

/** 짧은 입력칸. 숫자는 쉼표를 받을 수 있게 글자로 두고 저장할 때 바꾼다. */
export function InputField({ label, hideLabel, unit, ...props }: FieldProps & Omit<ComponentProps<"input">, "id" | "className">) {
  return (
    <Labeled label={label} hideLabel={hideLabel}>
      {(id) => (
        <span className="relative block">
          <input {...props} id={id} inputMode={unit ? "decimal" : props.inputMode} className={`${BOX} h-[38px] ${unit ? "pr-11" : ""}`} />
          {unit && <span aria-hidden className="absolute inset-y-0 right-3 flex items-center text-xs text-(--sub)">{unit}</span>}
        </span>
      )}
    </Labeled>
  );
}

export function TextArea({ label, ...props }: FieldProps & Omit<ComponentProps<"textarea">, "id" | "className">) {
  return (
    <Labeled label={label}>
      {(id) => <textarea rows={3} {...props} id={id} className={`${BOX} py-2 leading-6`} />}
    </Labeled>
  );
}

export function SelectField({ label, hideLabel, ...props }: FieldProps & Omit<ComponentProps<"select">, "id" | "className">) {
  return (
    <Labeled label={label} hideLabel={hideLabel}>
      {(id) => <select {...props} id={id} className={`${BOX} h-[38px]`} />}
    </Labeled>
  );
}

/** 여러 개를 고르는 알약 모양 버튼 */
export function Chip({ isOn, onClick, children }: { isOn: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onClick}
      className={`min-h-9 cursor-pointer rounded-full border px-3.5 text-xs font-bold transition ${
        isOn ? "border-(--brand) bg-(--brand) text-white" : "border-(--line) bg-(--field) text-(--sub) hover:text-(--brand)"
      }`}
    >
      {children}
    </button>
  );
}
