import { useEffect, useRef } from "react";

const TYPING = "input, textarea, select, dialog, [contenteditable]";

/** 들판에서 글쇠를 누르면 하는 일. 글쇠는 event.code(예: KeyC)로 적는다. 한글로 바뀌어 있어도 되고, 마우스가 들판에 갇혀 있을 때도 된다. 글을 쓰는 중에는 쉰다. */
export function useFieldKeys(actions: Record<string, () => void>) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });

  useEffect(() => {
    function press(event: KeyboardEvent) {
      const run = latest.current[event.code];
      if (!run || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest?.(TYPING)) return;
      event.preventDefault();
      run();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
}
