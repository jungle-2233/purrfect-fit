import type { ReactNode } from "react";

/** 무대 위쪽의 작은 버튼 */
export function StagePill({ disabled, onPress, children }: { disabled?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPress}
      className="shadow-pawfit-sm min-h-11 rounded-full bg-surface px-4 text-[13px] font-semibold text-brand transition hover:bg-white disabled:opacity-60"
    >
      {children}
    </button>
  );
}
