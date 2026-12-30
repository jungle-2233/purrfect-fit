"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ErrorText } from "@/components/Card";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import type { DogProfile } from "@/entities/pet/types";
import { useSubmit } from "../hooks/useSubmit";
import { BODY_MAX, isWritten, TITLE_MAX } from "../text";
import type { PostDraft } from "../types";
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

/** 질문이나 상담을 쓰는 칸. 견종과 몸무게를 함께 올리므로 등록한 아이가 있어야 쓸 수 있다. */
export function PostForm({ label, topics, firstTitle, profile, onSave, onClose, children }: Props) {
  const pathname = usePathname();
  const [draft, setDraft] = useState<PostDraft>({ topic: topics[0], title: firstTitle.slice(0, TITLE_MAX), body: "" });
  const { isSaving, error, submit } = useSubmit();

  if (profile.status === "loading") return <p className="text-[15px] text-foreground-muted">아이 정보를 불러오는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="text-[15px]">아이 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  const { dog } = profile;
  if (!dog) {
    const link = profile.needsLogin ? { href: `/login?next=${pathname}`, label: "로그인하기" } : { href: "/dog-profile", label: "강아지 등록하기" };
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-4">
        <p className="text-[15px]">{profile.needsLogin ? "로그인하면 글을 쓸 수 있어요." : "먼저 강아지를 등록해 주세요."}</p>
        <Link href={link.href} className={mainButton}>{link.label}</Link>
      </div>
    );
  }

  return (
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
  );
}
