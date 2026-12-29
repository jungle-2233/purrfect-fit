"use client";

import { PawCheckbox } from "@/components/PawCheckbox";

interface SignupTermsProps {
  agreedTerms: boolean;
  agreedPrivacy: boolean;
  marketingOptIn: boolean;
  onChangeTerms: (checked: boolean) => void;
  onChangePrivacy: (checked: boolean) => void;
  onChangeMarketing: (checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onOpenPolicy: (label: string) => void;
}

export function SignupTerms({
  agreedTerms,
  agreedPrivacy,
  marketingOptIn,
  onChangeTerms,
  onChangePrivacy,
  onChangeMarketing,
  onToggleAll,
  onOpenPolicy,
}: SignupTermsProps) {
  const allChecked = agreedTerms && agreedPrivacy && marketingOptIn;

  return (
    <div className="rounded-[6px] border border-surface-border bg-[#fafafa] p-3.5">
      <div className="border-b border-surface-border pb-2.5 text-xs">
        <PawCheckbox
          checked={allChecked}
          onChange={onToggleAll}
          label="전체 동의하기"
          labelClassName="gap-2.5 font-bold text-[#1f1917]"
        />
      </div>

      <div className="mt-2.5 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <PawCheckbox
            checked={agreedTerms}
            onChange={onChangeTerms}
            label="[필수] 이용약관 동의"
            labelClassName="gap-2.5 text-[#5c4e46]"
          />
          <button
            type="button"
            onClick={() => onOpenPolicy("이용약관")}
            className="shrink-0 cursor-pointer text-[#8b7e76] underline underline-offset-2 hover:text-[#1f1917]"
          >
            보기
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <PawCheckbox
            checked={agreedPrivacy}
            onChange={onChangePrivacy}
            label="[필수] 개인정보 수집·이용 동의"
            labelClassName="gap-2.5 text-[#5c4e46]"
          />
          <button
            type="button"
            onClick={() => onOpenPolicy("개인정보 수집·이용 안내")}
            className="shrink-0 cursor-pointer text-[#8b7e76] underline underline-offset-2 hover:text-[#1f1917]"
          >
            보기
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <PawCheckbox
            checked={marketingOptIn}
            onChange={onChangeMarketing}
            label="[선택] 혜택·기획전 알림 수신"
            labelClassName="gap-2.5 text-[#5c4e46]"
          />
        </div>
      </div>
    </div>
  );
}
