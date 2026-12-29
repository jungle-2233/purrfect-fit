"use client";

import { PawIcon } from "@/components/icons";

interface PawCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  labelClassName?: string;
  disabled?: boolean;
  required?: boolean;
}

export function PawCheckbox({
  checked,
  onChange,
  label,
  labelClassName = "text-[#5c4e46]",
  disabled,
  required,
}: PawCheckboxProps) {
  return (
    <label
      className={`group flex cursor-pointer select-none items-center gap-2 whitespace-nowrap ${labelClassName}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        required={required}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand/30 peer-focus-visible:ring-offset-1 ${
          checked
            ? "border-brand bg-brand text-white"
            : "border-[#d6cbc3] bg-white text-[#e2dad4] group-hover:border-brand/60 group-hover:text-brand/40"
        }`}
      >
        <PawIcon className="w-[12px]" />
      </span>
      <span>{label}</span>
    </label>
  );
}
