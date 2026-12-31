import type { DogAction } from "@/components/dog-3d/AnimatedDogViewer";

const ACTIONS: { action: DogAction; label: string }[] = [
  { action: "lick", label: "바닥 핥기" },
  { action: "walk", label: "걷기" },
];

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

interface DogActionsProps {
  action: DogAction | null;
  setAction: (action: DogAction | null) => void;
  /** 들판에서 뛰어다니기를 눌렀을 때. 없으면 버튼이 나오지 않는다. */
  onRoam?: () => void;
}

/** 강아지에게 동작을 시키는 버튼들 */
export function DogActions({ action, setAction, onRoam }: DogActionsProps) {
  return (
    <>
      {ACTIONS.map(({ action: name, label }) => (
        <Pill key={name} label={label} isOn={action === name} onPress={() => setAction(action === name ? null : name)} />
      ))}
      {onRoam && <Pill label="뛰어다니기" isOn={false} onPress={onRoam} />}
    </>
  );
}
