type Props<T extends string> = {
  name: string;
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
};

export function SegmentedControl<T extends string>({ name, label, options, value, onChange }: Props<T>) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="flex h-[38px] gap-[3px] rounded-full border border-(--line) bg-(--field) p-[2px]">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex flex-1 cursor-pointer items-center justify-center rounded-full text-[13px] font-bold text-(--sub) has-checked:bg-(--brand) has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand)"
          >
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
