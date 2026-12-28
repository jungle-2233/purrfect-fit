import type { ReactNode } from "react";
import type { DogAction } from "@/components/dog-3d/AnimatedDogViewer";
import { PawIcon } from "@/components/icons";

const ICON = "size-[17px]";
const LINE = {
  viewBox: "0 0 24 24", className: ICON, fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
} as const;

const ACTIONS: { action: DogAction; label: string; icon: ReactNode }[] = [
  {
    action: "shake",
    label: "몸털기",
    icon: <svg {...LINE}><path d="M9 4c-2 2.7 2 5.3 0 8s2 5.3 0 8M15 4c-2 2.7 2 5.3 0 8s2 5.3 0 8M4 9v6M20 9v6" /></svg>,
  },
  { action: "walk", label: "걸어보기", icon: <PawIcon className={ICON} /> },
];

interface DogActionsProps {
  action: DogAction | null;
  onAction: (action: DogAction | null) => void;
  isTurning: boolean;
  onTurning: (isTurning: boolean) => void;
}

/** 강아지 왼쪽에 세로로 놓는 동작 버튼. 한 번 더 누르면 멈춘다. */
export function DogActions({ action, onAction, isTurning, onTurning }: DogActionsProps) {
  return (
    <div role="group" aria-label="강아지 동작" className="absolute left-0 top-2 z-10 flex lg:top-1/2 lg:-translate-y-1/2 flex-col gap-1.5">
      {ACTIONS.map(({ action: name, label, icon }) => (
        <ActionButton key={name} label={label} icon={icon} isOn={action === name}
          onClick={() => onAction(action === name ? null : name)} />
      ))}
      <ActionButton
        label="자동회전"
        icon={<svg {...LINE}><path d="M20 5v5h-5M4 19v-5h5M5.5 9A7 7 0 0 1 17.6 7L20 10M4 14l2.4 3a7 7 0 0 0 12.1-2" /></svg>}
        isOn={isTurning}
        onClick={() => onTurning(!isTurning)}
      />
    </div>
  );
}

function ActionButton({ label, icon, isOn, onClick }: { label: string; icon: ReactNode; isOn: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onClick}
      className={`shadow-pawfit-sm flex size-[50px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-[14px] text-[11px] font-bold transition ${
        isOn ? "bg-brand text-white" : "bg-surface text-brand hover:bg-white"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
