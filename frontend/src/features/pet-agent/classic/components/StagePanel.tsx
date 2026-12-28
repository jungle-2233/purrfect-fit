"use client";

import { useRef, useState, type RefObject } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { toDogSize } from "../../dogSize";
import { useTryOn } from "../../try-on/useTryOn";
import { ConversationPanel, type ConversationPanelProps } from "./ConversationPanel";
import { PetProfileCard } from "./PetProfileCard";
import { PetStage } from "../../components/PetStage";

interface StagePanelProps extends Omit<ConversationPanelProps, "prompt" | "inputRef" | "collapsed" | "tryingOn"> {
  wornProductId: string | null;
  onStartNewChat?: () => void;
  activePet: DogProfile | null;
  profileNotice: string | null;
  stageRef: RefObject<HTMLDivElement | null>;
}

export function StagePanel({ activePet, profileNotice, stageRef, onStartNewChat, wornProductId, ...conversation }: StagePanelProps) {
  const [showProfile, setShowProfile] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const tryingOn = wornProductId !== null;
  const [chat, setChat] = useState({ productId: wornProductId, collapsed: tryingOn });
  if (chat.productId !== wornProductId) {
    setChat({ productId: wornProductId, collapsed: tryingOn });
  }
  const profile = useDogProfile();
  const tryOn = useTryOn(profile);

  return (
    <aside className="relative flex min-w-0 w-full flex-col lg:min-h-(--column-height) xl:w-[468px]">
      <div className="order-[-2] mb-2 flex min-h-7 flex-wrap items-center gap-2">
        <h2 className="truncate text-[24px] font-black leading-none text-foreground">
          {activePet ? activePet.name : "아이 미선택"}
        </h2>
        {onStartNewChat && (
          <button
            type="button"
            className="relative flex h-7 shrink-0 items-center gap-1 rounded-full border border-surface-border bg-surface px-3 text-xs font-bold text-brand after:absolute after:inset-x-0 after:-inset-y-2 hover:bg-brand-soft"
            onClick={() => {
                onStartNewChat();
                setChat({ productId: wornProductId, collapsed: false });
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <span aria-hidden className="text-base font-medium">+</span>새 대화
          </button>
        )}
        {tryingOn && (
          <button type="button" aria-expanded={!chat.collapsed} aria-controls="pet-chat-history"
            className="min-h-9 rounded-full bg-brand-soft px-3 text-xs font-bold text-brand"
            onClick={() => setChat({ productId: wornProductId, collapsed: !chat.collapsed })}>
            {chat.collapsed ? "대화 펼치기" : "대화 접기"}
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
      <ConversationPanel {...conversation} inputRef={inputRef}
        collapsed={chat.collapsed} tryingOn={tryingOn}
        onSend={() => {
          if (chat.collapsed) setChat({ productId: wornProductId, collapsed: false });
          conversation.onSend();
        }}
        prompt={activePet ? `${activePet.name}에게 말하기` : "펫 에이전트에게 말하기"} />
      <PetStage size={toDogSize(activePet)} stageRef={stageRef} profile={profile} tryOn={tryOn} showTestPickers={false} />
    </aside>
  );
}
