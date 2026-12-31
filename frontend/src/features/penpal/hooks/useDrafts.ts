import { useState } from "react";
import type { LetterDraft } from "../types";

/** 보낼 때마다가 아니라 글이 바뀔 때마다 번호를 새로 만든다. 그대로 다시 보내면 한 통만 저장되고, 고쳐 보내면 새 편지가 된다. */
const newDraft = (body: string): LetterDraft => ({ letterId: crypto.randomUUID(), body });

const EMPTY: LetterDraft = { letterId: "", body: "" };

/** 상대마다 쓰던 글. 다른 화면에 다녀와도 남고, 앞 상대에게 쓰던 글이 다른 상대에게 가지 않는다. */
export function useDrafts() {
  const [drafts, setDrafts] = useState<Record<string, LetterDraft>>({});
  return {
    draftOf: (petId: string): LetterDraft => drafts[petId] ?? EMPTY,
    write: (petId: string, body: string) =>
      setDrafts((before) => ({ ...before, [petId]: newDraft(body) })),
    clear: (petId: string) => setDrafts((before) => ({ ...before, [petId]: EMPTY })),
  };
}
