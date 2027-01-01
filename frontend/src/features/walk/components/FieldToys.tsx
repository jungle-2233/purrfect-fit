import { useEffect, useRef } from "react";

const TYPING = "input, textarea, select, dialog, [contenteditable]";

type Props = { onThrow: () => void; onTug: () => void };

/** 들판에서 장난감을 꺼내는 버튼. 마우스가 들판에 갇혀 있을 때도 쓸 수 있게 F와 G로도 된다. */
export function FieldToys({ onThrow, onTug }: Props) {
  const keys = useRef<Record<string, () => void>>({});
  useEffect(() => {
    keys.current = { KeyF: onThrow, KeyG: onTug };
  });

  useEffect(() => {
    function press(event: KeyboardEvent) {
      const play = keys.current[event.code]; // 한글로 바뀌어 있어도 되게 글쇠의 자리로 본다
      if (!play || event.repeat || event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest?.(TYPING)) return;
      event.preventDefault();
      play();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  const toys = [["공 던지기", "F", onThrow], ["터그 놀이", "G", onTug]] as const;
  return (
    <div className="flex gap-2">
      {toys.map(([name, key, onPlay]) => (
        <button key={key} type="button" onClick={onPlay} aria-keyshortcuts={key}
          className="flex min-h-11 flex-1 items-center justify-between rounded-full bg-surface px-4 font-bold text-brand transition hover:bg-white pointer-coarse:justify-center">
          {name} <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">{key}</kbd>
        </button>
      ))}
    </div>
  );
}
