import { useFieldKeys } from "../hooks/useFieldKeys";
import { letGo } from "./parts";

export type FieldAction = {
  name: string;
  /** 누를 글쇠. 영어 대문자 하나 */
  letter: string;
  run: () => void;
};

/** 들판에서 하는 일의 버튼. 마우스가 들판에 갇혀 있을 때도 쓸 수 있게 글쇠로도 된다. */
export function FieldActions({ actions }: { actions: FieldAction[] }) {
  useFieldKeys(Object.fromEntries(actions.map(({ letter, run }) => [`Key${letter}`, run])));
  return actions.map(({ name, letter, run }) => (
    <button key={letter} type="button" aria-keyshortcuts={letter} onClick={(event) => { letGo(event); run(); }}
      className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface px-3 font-bold whitespace-nowrap text-brand transition hover:bg-white lg:min-h-9 lg:text-[13px]">
      {name} <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">{letter}</kbd>
    </button>
  ));
}
