import { useId } from "react";

type Props<T extends string | number> = {
  label: string;
  hint?: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
};

/** 하나를 고르는 알약 버튼 묶음 */
export function Choices<T extends string | number>({ label, hint, options, value, onChange }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="text-[15px] font-bold">{label}</legend>
      {hint && <p className="text-[14px] text-foreground-muted">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center rounded-full bg-surface px-4 text-[14px] font-semibold text-brand transition hover:bg-white has-checked:bg-brand has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
