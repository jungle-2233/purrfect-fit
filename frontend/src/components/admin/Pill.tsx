const TONES = {
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  safe: "bg-safe-soft text-safe",
};

/** 신고의 상태를 적는 작은 표시 */
export function Pill({ tone, children }: { tone: keyof typeof TONES; children: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs leading-none font-bold ${TONES[tone]}`}>{children}</span>;
}
