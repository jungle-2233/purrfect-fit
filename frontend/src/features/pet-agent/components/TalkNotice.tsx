"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { DOG_PROFILE_CHANGE } from "@/entities/pet/api";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { productImage } from "@/entities/product/api";
import { talkNotice, type TalkNoticeText } from "../talkNotice";
import { getTalk, NO_TALK, resetTalk, stopTurn, subscribeTalk, type Turn } from "../talkStore";

const TALK_PAGE = /^\/pet-agent(\/|$)/;
// 입력이나 결제에 집중하는 화면과 판매자 화면에서는 방해가 된다.
const HIDDEN = /^\/(login|signup|onboarding|order|seller)(\/|$)/;
const PILL = "flex min-h-[58px] max-w-full items-center gap-3 rounded-full py-1.5 pl-[7px] text-left text-[15px] font-bold tracking-[-0.01em] shadow-[0_14px_30px_rgba(42,33,30,0.2)] sm:text-[16px]";
const CIRCLE = "flex size-11 shrink-0 items-center justify-center rounded-full";
const DOT = "size-[7px] animate-bounce rounded-full bg-brand-soft motion-reduce:animate-none";

function Picking({ text, label }: { text: string; label: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="flex flex-col-reverse items-start gap-2">
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={`${PILL} bg-brand pr-[18px] text-white hover:bg-brand-hover`}>
        <span aria-hidden className={`${CIRCLE} bg-brand-soft text-brand`}><PawIcon className="w-6" /></span>
        {label}
        <span aria-hidden className="flex gap-[5px]">
          <span className={DOT} />
          <span className={`${DOT} [animation-delay:150ms]`} />
          <span className={`${DOT} [animation-delay:300ms]`} />
        </span>
      </button>
      {isOpen && (
        <div className="w-[300px] max-w-full space-y-3 rounded-[26px] bg-white p-4 shadow-[0_14px_30px_rgba(42,33,30,0.2)]">
          <p className="wrap-anywhere line-clamp-3 rounded-[18px] bg-surface-muted px-4 py-3 text-[14px] leading-[1.5] text-brand">{text}</p>
          <div className="flex gap-2 text-[14px] font-bold">
            <Link href="/pet-agent" className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-brand px-3 text-white hover:bg-brand-hover">대화로 가기</Link>
            <button type="button" onClick={stopTurn} className="min-h-11 flex-1 rounded-full bg-surface-muted px-3 text-brand hover:bg-brand-soft">그만 고르기</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Finished({ turn, notice }: { turn: Turn; notice: TalkNoticeText }) {
  const pictures = turn.status === "answered" ? (turn.answer.result?.recommended ?? []).slice(0, 2) : [];
  return (
    <div className={`${PILL} bg-white pr-1.5 text-foreground ${notice.kind === "reply" ? "ring-2 ring-brand" : ""}`}>
      <Link href="/pet-agent" className="flex min-w-0 items-center gap-3">
        {pictures.length ? (
          <span className="flex shrink-0 pl-1">
            {pictures.map((item) => (
              <AssetImage key={item.productId} src={productImage(item)} alt="" loading="eager" className="size-10 rounded-[13px] border-2 border-white bg-white object-cover not-first:-ml-3" />
            ))}
          </span>
        ) : (
          <span aria-hidden className={`${CIRCLE} ${notice.kind === "failed" ? "bg-danger text-[22px] text-white" : "bg-brand-soft text-brand"}`}>
            {notice.kind === "failed" ? "!" : <PawIcon className="w-6" />}
          </span>
        )}
        <span className="min-w-0">{notice.label}</span>
        <span className="shrink-0 rounded-full bg-brand px-3.5 py-[7px] text-[14px] text-white">{notice.action}</span>
      </Link>
      <button type="button" aria-label="알림 닫기" onClick={() => resetTalk()} className="flex size-11 shrink-0 items-center justify-center rounded-full text-[22px] font-normal text-foreground-muted hover:bg-surface-muted">
        <span aria-hidden>×</span>
      </button>
    </div>
  );
}

/** 기다리는 질문이 지금 강아지의 것으로 확인됐는지. 다른 아이로 바뀌었으면 요청과 답을 버린다. */
function useIsSamePet(petId: string | null) {
  const profile = useDogProfile();
  const [outdated, setOutdated] = useState<typeof profile | null>(null);
  useEffect(() => {
    // 강아지 정보가 바뀌면 새로 불러올 때까지 지금 아는 정보를 믿지 않는다
    const distrust = () => setOutdated(profile);
    window.addEventListener(DOG_PROFILE_CHANGE, distrust);
    return () => window.removeEventListener(DOG_PROFILE_CHANGE, distrust);
  }, [profile]);

  const isKnown = profile.status === "ready" && profile !== outdated;
  const isSame = isKnown && (profile.dog?.petId ?? null) === petId;
  useEffect(() => {
    if (isKnown && !isSame) resetTalk();
  }, [isKnown, isSame]);
  return isSame;
}

/** 알림을 숨긴 화면에서도 떠 있으면서 강아지가 바뀌는지 지켜본다. */
function Notice({ turn, petId, isHidden }: { turn: Turn; petId: string | null; isHidden: boolean }) {
  const isSamePet = useIsSamePet(petId);
  const notice = isSamePet && !isHidden ? talkNotice(turn) : null;

  // 위쪽은 카테고리 메뉴와 제목을 가린다. 휴대폰에서는 오른쪽 아래의 "콩이에게 물어보기"보다 위에 둔다.
  return (
    <>
      <p role="status" className="sr-only">{notice?.label}</p>
      {notice && (
        <aside aria-label="펫 에이전트 알림" className="fixed bottom-24 left-4 z-30 max-w-[calc(100vw-32px)] md:bottom-6 md:left-6">
          {turn.status === "sending" ? <Picking text={turn.text} label={notice.label} /> : <Finished turn={turn} notice={notice} />}
        </aside>
      )}
    </>
  );
}

/** 다른 화면을 보는 동안 펫 에이전트가 고르는 중인지, 다 골랐는지 알린다. */
export function TalkNotice() {
  const pathname = usePathname();
  const { turn, petId } = useSyncExternalStore(subscribeTalk, getTalk, () => NO_TALK);
  // 대화 화면은 강아지가 바뀌는 것을 스스로 처리한다
  if (!turn || TALK_PAGE.test(pathname)) return null;
  return <Notice turn={turn} petId={petId} isHidden={HIDDEN.test(pathname)} />;
}
