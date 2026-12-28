"use client";

import { useRef, useState, type RefObject } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { toDogSize } from "../dogSize";
import { TryOnBar } from "../try-on/TryOnBar";
import { useTryOn } from "../try-on/useTryOn";
import { ConversationPanel, type ConversationPanelProps } from "./ConversationPanel";
import { PetProfileCard } from "./PetProfileCard";
import { PetStage } from "./PetStage";

interface StagePanelProps extends Omit<ConversationPanelProps, "prompt" | "inputRef" | "wornProduct"> {
  onStartNewChat?: () => void;
  activePet: DogProfile | null;
  profileNotice: string | null;
  stageRef: RefObject<HTMLDivElement | null>;
}

export function StagePanel({ activePet, profileNotice, stageRef, onStartNewChat, ...conversation }: StagePanelProps) {
  const [showProfile, setShowProfile] = useState(false);
  const tryOn = useTryOn(useDogProfile());
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="relative flex min-w-0 w-full flex-col rounded-[24px] bg-background p-4 lg:min-h-(--column-height) xl:w-[468px]">
      <div className="order-[-2] mb-2 flex h-7 items-center gap-3">
        <h2 className="truncate text-[24px] font-black leading-none text-foreground">
          {activePet ? activePet.name : "아이 미선택"}
        </h2>
        {onStartNewChat && (
          <button
            type="button"
            className="relative flex h-7 shrink-0 items-center gap-1 rounded-full border border-surface-border bg-surface px-3 text-xs font-bold text-brand after:absolute after:inset-x-0 after:-inset-y-2 hover:bg-brand-soft"
            onClick={() => {
              onStartNewChat();
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <span aria-hidden className="text-base font-medium">+</span>새 대화
          </button>
        )}
        {activePet && (
          <button
            type="button"
            onClick={() => setShowProfile((prev) => !prev)}
            className="ml-auto shrink-0 text-[13px] font-bold text-brand hover:underline"
          >
            {showProfile ? "프로필 닫기 ×" : "프로필 보기 ›"}
          </button>
        )}
      </div>

      {showProfile && activePet && <div className="order-[-2]"><PetProfileCard activePet={activePet} /></div>}
      {profileNotice && <p role="status" className="order-[-2] mb-2 text-xs text-foreground-muted">{profileNotice}</p>}
      <ConversationPanel {...conversation} wornProduct={<TryOnBar tryOn={tryOn} />} inputRef={inputRef} prompt={activePet ? `${activePet.name}에게 말하기` : "펫 에이전트에게 말하기"} />
      <PetStage size={toDogSize(activePet)} stageRef={stageRef} tryOn={tryOn} />
    </aside>
  );
}
