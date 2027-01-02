import { SegmentedControl } from "@/components/SegmentedControl";
import type { AccountType } from "@/entities/session/types";

const OPTIONS: { value: AccountType; label: string }[] = [
  { value: "buyer", label: "소비자" },
  { value: "seller", label: "판매자" },
];

interface AccountTypePickerProps {
  value: AccountType;
  onChange: (value: AccountType) => void;
  notes: Record<AccountType, string>;
}

/** 로그인과 회원가입 맨 위에서 소비자와 판매자를 고른다. */
export function AccountTypePicker({ value, onChange, notes }: AccountTypePickerProps) {
  return (
    <div className="[--field:var(--surface)] [--line:var(--surface-border)] [--sub:var(--foreground-muted)]">
      <SegmentedControl name="account-type" label="회원 종류" options={OPTIONS} value={value} onChange={onChange} />
      <p aria-live="polite" className="mt-2 text-center text-xs text-[#786b63]">{notes[value]}</p>
    </div>
  );
}
