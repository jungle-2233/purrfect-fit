"use client";

import { useState, type RefObject } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { toDogSize } from "../dogSize";
import { ConversationPanel, type ConversationPanelProps } from "./ConversationPanel";
import { PetProfileCard } from "./PetProfileCard";
import { PetStage } from "./PetStage";

interface StagePanelProps extends Omit<ConversationPanelProps, "prompt"> {
  activePet: DogProfile | null;
  profileNotice: string | null;
  stageRef: RefObject<HTMLDivElement | null>;
}

export function StagePanel({ activePet, profileNotice, stageRef, ...conversation }: StagePanelProps) {
  const [showProfile, setShowProfile] = useState(false);

  return (
    <aside className="relative flex min-w-0 w-full flex-col lg:min-h-(--column-height) xl:w-[468px]">
      <div className="mb-2 flex h-7 items-center justify-between gap-2">
        <h2 className="truncate text-[24px] font-black leading-none text-foreground">
          {activePet ? activePet.name : "아이 미선택"}
        </h2>
        {activePet && (
          <button
            type="button"
            onClick={() => setShowProfile((prev) => !prev)}
            className="shrink-0 text-[13px] font-bold text-brand hover:underline"
          >
            {showProfile ? "프로필 닫기 ×" : "프로필 보기 ›"}
          </button>
        )}
      </div>

      {showProfile && activePet && <PetProfileCard activePet={activePet} />}
      {profileNotice && <p role="status" className="mb-2 text-xs text-foreground-muted">{profileNotice}</p>}

      <ConversationPanel {...conversation} prompt={activePet ? `${activePet.name}에게 말하기` : "펫 에이전트에게 말하기"} />
      <PetStage size={toDogSize(activePet)} stageRef={stageRef} />
    </aside>
  );
}
