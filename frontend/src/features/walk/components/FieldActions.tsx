import { useEffect, useRef } from "react";

const TYPING = "input, textarea, select, dialog, [contenteditable]";

export type FieldAction = {
  name: string;
  /** 누를 글쇠. 글쇠의 자리로 보므로 영어 대문자 하나 */
  letter: string;
  run: () => void;
};

/** 들판에서 하는 일의 버튼. 마우스가 들판에 갇혀 있을 때도 쓸 수 있게 글쇠로도 된다. */
export function FieldActions({ actions }: { actions: FieldAction[] }) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });

  useEffect(() => {
    function press(event: KeyboardEvent) {
      const action = latest.current.find(({ letter }) => event.code === `Key${letter}`); // 한글로 바뀌어 있어도 된다
      if (!action || event.repeat || event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest?.(TYPING)) return;
      event.preventDefault();
      action.run();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  return (
    <div className="flex gap-2">
      {actions.map(({ name, letter, run }) => (
        <button key={letter} type="button" aria-keyshortcuts={letter}
          onClick={({ currentTarget, detail }) => {
            if (detail) currentTarget.blur(); // 마우스로 눌렀으면 이어서 치는 엔터가 이 버튼이 아니라 채팅을 열게
            run();
          }}
          className="flex min-h-11 flex-1 items-center justify-between gap-1 rounded-full bg-surface px-3.5 font-bold whitespace-nowrap text-brand transition hover:bg-white pointer-coarse:justify-center">
          {name} <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">{letter}</kbd>
        </button>
      ))}
    </div>
  );
}
