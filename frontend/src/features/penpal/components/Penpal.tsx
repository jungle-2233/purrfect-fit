"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useState, type ReactNode } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useDrafts } from "../hooks/useDrafts";
import { usePenpal } from "../hooks/usePenpal";
import { SLOT_MAX, takesSlot } from "../text";
import type { PenpalDog, PenpalThread } from "../types";
import { BoxScreen } from "./BoxScreen";
import { DrawScreen } from "./DrawScreen";
import { JoinScreen } from "./JoinScreen";
import { LeaveButton } from "./LeaveButton";
import { LettersScreen } from "./LettersScreen";
import { PenpalLayout } from "./PenpalLayout";
import { WriteScreen } from "./WriteScreen";

const TO_LIST = { href: "/penpal", label: "목록으로 가기" };

/** 개개팅: 로그인과 강아지를 확인한 뒤 참여 → 새 강아지 만나기 → 첫 편지 → 대화창으로 이어진다. */
export function Penpal() {
  const profile = useDogProfile();
  if (profile.status === "loading") return <Notice title="개개팅을 여는 중이에요." />;
  if (profile.status === "failed") return <Notice title="강아지 정보를 불러오지 못했어요." text="새로고침해 주세요." />;
  if (profile.needsLogin) {
    return <Notice title="로그인하고 강아지 친구를 만나요." text="보호자끼리 편지를 주고받는 펜팔이에요." link={{ href: "/login?next=/penpal", label: "로그인하기" }} />;
  }
  if (!profile.dog) {
    return <Notice title="먼저 강아지를 등록해 주세요." text="우리 아이와 닮은 친구를 찾아 드려요." link={{ href: "/dog-profile", label: "강아지 등록하기" }} />;
  }
  return <Flow key={profile.dog.petId} dog={profile.dog} />;
}

/** 주소에 따라 화면을 고른다. id가 있으면 대화창, view=new면 새 강아지 만나기, 없으면 편지함이다. */
function Flow({ dog }: { dog: DogProfile }) {
  const router = useRouter();
  const params = useSearchParams();
  const { penpal, isBusy, error, clearError, refresh, setPenpal, rejoin, leave, redraw, send } = usePenpal();
  /** 첫 편지를 쓰는 상대와 고른 질문. 그사이 뽑힌 상대가 바뀌어도 쓰던 상대에게 남는다. */
  const [writing, setWriting] = useState<{ dog: PenpalDog; question: string } | null>(null);
  /** 마지막으로 연 대화. 답장 기한이 지나 편지함에서 사라져도 신고하고 차단할 수 있게 남긴다. */
  const [opened, setOpened] = useState<PenpalThread | null>(null);
  /** 방금 끝낸 펜팔의 안내. 다른 화면을 열면 지운다. */
  const [notice, setNotice] = useState<string | null>(null);
  const drafts = useDrafts();

  if (!penpal) return <Notice title={error ? "잠시 문제가 생겼어요." : "개개팅을 여는 중이에요."} text={error ?? undefined} />;
  const { isOn, isSuspended, drawn, redrawsLeft, replyLimitMinutes, nextFirstLetterAt, threads } = penpal;
  const hasThreads = threads.length > 0;
  const hasSlot = threads.filter(takesSlot).length < SLOT_MAX;
  const penpalId = params.get("id");

  if (notice && (penpalId || params.get("view"))) setNotice(null);

  if (notice && !hasThreads) {
    return <Notice title={`${notice}.`} text={isOn ? "새 친구에게 편지를 보내 보세요." : undefined} link={{ href: "/penpal?view=new", label: isOn ? "새 강아지 만나기" : "처음으로 가기" }} />;
  }
  if (penpalId) {
    const found = threads.find((other) => other.penpalId === penpalId);
    if (found && found !== opened) setOpened(found);
    const isLate = !found && opened?.penpalId === penpalId && opened.status === "waiting" && !opened.isFirstMine;
    const thread = found ?? (isLate ? { ...opened, status: "ended" as const } : null);
    if (!thread) return <Notice title="이 펜팔을 찾을 수 없어요." text="끝났거나 없는 펜팔이에요." link={TO_LIST} />;
    const { petId } = thread.dog;
    return (
      <LettersScreen key={penpalId} dog={dog} thread={thread} hasSlot={hasSlot} isSuspended={isSuspended} draft={drafts.draftOf(petId)}
        onWrite={(body) => drafts.write(petId, body)} onSent={() => drafts.clear(petId)} onChanged={refresh}
        onEnded={(next, endedNotice) => startTransition(() => {
          router.replace("/penpal");
          setPenpal(next);
          setNotice(endedNotice);
          drafts.clear(petId);
        })} />
    );
  }
  if (isSuspended && !hasThreads) {
    return <Notice title="새 펜팔을 시작할 수 없어요." text="운영 기준에 따라 개개팅 이용이 정지됐어요." link={{ href: "/", label: "쇼핑몰로 가기" }} />;
  }
  if (!isOn && !hasThreads) return <JoinScreen dog={dog} onJoined={setPenpal} />;
  if (hasThreads && (!isOn || !hasSlot || params.get("view") !== "new")) {
    return <BoxScreen dog={dog} penpal={penpal} notice={notice} isBusy={isBusy} error={error} onRejoin={() => void rejoin()} onLeave={() => void leave()} />;
  }
  if (writing) {
    const { petId } = writing.dog;
    const draft = drafts.draftOf(petId);
    return (
      <WriteScreen dog={writing.dog} question={writing.question} body={draft.body} replyLimitMinutes={replyLimitMinutes} isBusy={isBusy} error={error}
        onQuestion={(question) => setWriting({ ...writing, question })} onChange={(body) => drafts.write(petId, body)}
        onBack={() => {
          clearError();
          setWriting(null);
        }}
        onSend={() => void send(petId, draft, (next) => {
          const sent = next.threads.find((thread) => thread.dog.petId === petId);
          router.replace(sent ? `/penpal?id=${sent.penpalId}` : "/penpal");
          setWriting(null);
          drafts.clear(petId);
        })} />
    );
  }
  /** 편지함이 비어 있으면 편지함 화면이 없어 여기서 끈다. */
  const leaveButton = !hasThreads && (
    <div className="flex flex-col items-start">
      <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
      <LeaveButton isBusy={isBusy} onLeave={() => void leave()} />
    </div>
  );
  if (nextFirstLetterAt) {
    return <Notice title="오늘은 첫 편지를 보냈어요." text="새 첫 편지는 하루에 한 통 보낼 수 있어요. 내일 새 강아지를 만나 보세요." link={hasThreads ? TO_LIST : undefined}>{leaveButton}</Notice>;
  }
  if (!drawn) {
    return <Notice title="지금은 만날 친구가 없어요." text="새 친구가 참여하면 만날 수 있어요. 나중에 다시 와 주세요." link={hasThreads ? TO_LIST : undefined}>{leaveButton}</Notice>;
  }
  return (
    <DrawScreen myName={dog.name} drawn={drawn} redrawsLeft={redrawsLeft} isBusy={isBusy} error={error} hasThreads={hasThreads}
      onRedraw={() => void redraw()} onLeave={() => void leave()} onWrite={(question) => setWriting({ dog: drawn.dog, question })} />
  );
}

/** 아직 시작할 수 없을 때의 안내 */
function Notice({ title, text, link, children }: { title: string; text?: string; link?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <PenpalLayout
      title={title}
      intro={
        <>
          {text && <p className="text-[16px] leading-[1.5] text-foreground-muted">{text}</p>}
          {link && (
            <Link href={link.href} className="inline-flex min-h-12 items-center self-start rounded-full bg-brand px-6 text-[15px] font-bold text-white transition hover:bg-brand-hover">
              {link.label}
            </Link>
          )}
          {children}
        </>
      }
    />
  );
}
