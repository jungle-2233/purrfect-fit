import { useState } from "react";
import type { LetterDraft } from "../types";

const EMPTY: LetterDraft = { letterId: "", body: "" };

/** 상대마다 쓰던 글. 다른 화면에 다녀와도 남고, 앞 상대에게 쓰던 글이 다른 상대에게 가지 않는다. */
export function useDrafts() {
  const [drafts, setDrafts] = useState<Record<string, LetterDraft>>({});
  return {
    draftOf: (petId: string): LetterDraft => drafts[petId] ?? EMPTY,
    write: (petId: string, body: string) =>
      setDrafts((before) => ({ ...before, [petId]: { letterId: before[petId]?.letterId || crypto.randomUUID(), body } })),
    clear: (petId: string) => setDrafts((before) => ({ ...before, [petId]: EMPTY })),
  };
}
