"use client";

import { useState, type ReactNode } from "react";
import { ErrorText } from "@/components/Card";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import type { DogProfile } from "@/entities/pet/types";
import { useSubmit } from "../hooks/useSubmit";
import { BODY_MAX, isWritten, TITLE_MAX } from "../text";
import type { PostDraft } from "../types";
import { WriterGate } from "./WriterGate";
import { chipStyle, fieldStyle, mainButton, softButton } from "./styles";

type Props = {
  label: string;
  topics: string[];
  /** 검색하던 말을 제목으로 이어서 쓴다. */
  firstTitle: string;
  profile: ReturnType<typeof useDogProfile>;
  onSave: (draft: PostDraft, dog: DogProfile) => Promise<void>;
  onClose: () => void;
  children?: ReactNode;
};

/** 질문이나 상담을 쓰는 칸 */
export function PostForm({ label, topics, firstTitle, profile, onSave, onClose, children }: Props) {
  const [draft, setDraft] = useState<PostDraft>({ topic: topics[0], title: firstTitle.slice(0, TITLE_MAX), body: "" });
  const { isSaving, error, submit } = useSubmit();

  return (
    <WriterGate profile={profile}>
      {(dog) => (
        <form
          aria-label={label}
          className="flex flex-col gap-4 rounded-2xl border border-surface-border p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await submit(() => onSave(draft, dog))) onClose();
          }}
        >
          <fieldset>
            <legend className="mb-2 text-[14px] font-bold">주제</legend>
            <div className="flex flex-wrap gap-2">
              {topics.map((topic) => (
                <button key={topic} type="button" aria-pressed={draft.topic === topic} onClick={() => setDraft({ ...draft, topic })} className={chipStyle}>{topic}</button>
              ))}
            </div>
          </fieldset>
          <label className="text-[14px] font-bold">
            제목
            <input autoFocus required maxLength={TITLE_MAX} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={`mt-2 font-normal ${fieldStyle}`} />
          </label>
          <label className="text-[14px] font-bold">
            내용
            <textarea required rows={4} maxLength={BODY_MAX} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} className={`mt-2 resize-y font-normal ${fieldStyle}`} />
          </label>
          {children}
          <ErrorText id="post-error">{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={softButton}>취소</button>
            <button type="submit" disabled={isSaving || !isWritten(draft)} className={mainButton}>{isSaving ? "올리는 중" : "올리기"}</button>
          </div>
        </form>
      )}
    </WriterGate>
  );
}
