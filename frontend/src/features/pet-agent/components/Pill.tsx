/** 강아지 위의 작은 버튼 */
export function Pill({ label, isOn, onPress }: { label: string; isOn: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onPress}
      className={`shadow-pawfit-sm h-[30px] whitespace-nowrap rounded-full px-[13px] text-[12px] font-bold transition ${
        isOn ? "bg-brand text-white" : "bg-white/60 text-foreground-muted backdrop-blur-sm hover:text-brand"
      }`}
    >
      {label}
    </button>
  );
}
