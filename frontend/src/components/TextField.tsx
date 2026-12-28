type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: "text" | "date" | "password";
  autoComplete?: string;
  unit?: string;
  placeholder?: string;
  max?: string;
};

/** 오류 문구는 카드가 보여 주고, 여기서는 `<id>-error`로 연결만 한다. */
export function TextField({ id, label, value, onChange, error, type = "text", autoComplete, unit, placeholder, max }: Props) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-xs text-(--sub)">
        {label}
      </label>
      <div
        className={`flex h-[38px] items-center rounded-[10px] border bg-(--field) px-3 focus-within:outline-2 focus-within:outline-(--brand) ${
          error ? "border-(--danger)" : "border-(--line)"
        }`}
      >
        <input
          id={id}
          type={type}
          autoComplete={autoComplete}
          inputMode={unit ? "decimal" : undefined}
          value={value}
          max={max}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="w-full min-w-0 bg-transparent text-sm font-bold outline-none placeholder:font-normal placeholder:text-(--sub)"
        />
        {unit && <span className="ml-1 text-xs text-(--sub)">{unit}</span>}
      </div>
    </div>
  );
}
