"use client";

import Link from "next/link";
import { useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { usePenpal } from "../hooks/usePenpal";
import { limitText } from "../text";
import { DrawScreen } from "./DrawScreen";
import { JoinScreen } from "./JoinScreen";
import { PenpalLayout } from "./PenpalLayout";
import { PhotoStage } from "./PhotoStage";
import { WriteScreen } from "./WriteScreen";

/** 개개팅: 로그인과 강아지를 확인한 뒤 참여 → 새 강아지 만나기 → 첫 편지로 이어진다. */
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

function Flow({ dog }: { dog: DogProfile }) {
  const { penpal, isBusy, error, onJoined, redraw, send } = usePenpal();
  const [question, setQuestion] = useState<string | null>(null);
  // 누구에게 쓰던 글인지 함께 적어, 다시 뽑은 상대에게 앞 상대에게 쓰던 글이 가지 않게 한다.
  const [draft, setDraft] = useState({ petId: "", body: "" });
  const [isSent, setIsSent] = useState(false);

  if (!penpal) return <Notice title={error ? "잠시 문제가 생겼어요." : "개개팅을 여는 중이에요."} text={error ?? undefined} />;
  if (!penpal.isOn) return <JoinScreen dog={dog} onJoined={onJoined} />;
  if (!penpal.drawn) return <Notice title="지금은 만날 친구가 없어요." text="새 친구가 참여하면 만날 수 있어요. 나중에 다시 와 주세요." />;

  const { drawn, redrawsLeft, replyLimitMinutes } = penpal;
  const { petId, name } = drawn.dog;
  if (isSent) {
    return (
      <PenpalLayout
        title={`${name} 보호자에게 편지를 보냈어요.`}
        intro={<p role="status" className="text-[16px] leading-[1.5] text-foreground-muted">{limitText(replyLimitMinutes)} 안에 답장이 오면 펜팔이 돼요.</p>}
        stage={<PhotoStage dog={drawn.dog} />}
      />
    );
  }
  if (question === null) {
    return (
      <DrawScreen myName={dog.name} drawn={drawn} redrawsLeft={redrawsLeft} isBusy={isBusy} error={error}
        onRedraw={() => void redraw()} onWrite={setQuestion} />
    );
  }
  const body = draft.petId === petId ? draft.body : "";
  return (
    <WriteScreen dog={drawn.dog} question={question} body={body} replyLimitMinutes={replyLimitMinutes} isBusy={isBusy} error={error}
      onQuestion={setQuestion} onChange={(next) => setDraft({ petId, body: next })} onBack={() => setQuestion(null)}
      onSend={async () => setIsSent(await send(petId, body))} />
  );
}

/** 아직 시작할 수 없을 때의 안내 */
function Notice({ title, text, link }: { title: string; text?: string; link?: { href: string; label: string } }) {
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
        </>
      }
    />
  );
}
