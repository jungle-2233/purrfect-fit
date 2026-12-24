"use client";

import { useState } from "react";

interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete?: string;
}

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete = "current-password",
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-bold text-[#332a26]"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="h-11 w-full rounded-[6px] border border-surface-border bg-[#f8f4f0]/60 px-3.5 pr-11 text-sm text-[#1f1917] placeholder:text-[#9c8f87] transition focus:border-[#1f1917] focus:bg-white focus:outline-none"
        />
        <button
          type="button"
          aria-label={visible ? `${label} 숨기기` : `${label} 표시`}
          aria-pressed={visible}
          onClick={() => setVisible((prev) => !prev)}
          className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-[#786b63] transition hover:text-[#1f1917]"
        >
          <PasswordVisibilityIcon visible={visible} />
        </button>
      </div>
    </div>
  );
}

function PasswordVisibilityIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {visible ? (
        <>
          <path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="2.8" />
        </>
      ) : (
        <>
          <path d="M10.7 5.7A9.7 9.7 0 0 1 12 5.5c5.7 0 9.5 6.5 9.5 6.5a17.2 17.2 0 0 1-2.8 3.6" />
          <path d="M6.3 6.8A16.8 16.8 0 0 0 2.5 12s3.8 6.5 9.5 6.5a9.4 9.4 0 0 0 4.3-1" />
          <path d="M14.1 14.1a2.8 2.8 0 0 1-4.2-3.9" />
          <path d="M3.5 3.5l17 17" />
        </>
      )}
    </svg>
  );
}
