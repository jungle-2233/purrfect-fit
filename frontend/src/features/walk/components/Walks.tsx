"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMyOutfit } from "../hooks/useMyOutfit";
import { useWalks } from "../hooks/useWalks";
import type { ConfirmedWalk, PastWalk } from "../types";
import { ApplyScreen } from "./ApplyScreen";
import { CreateScreen } from "./CreateScreen";
import { EmptyScreen } from "./EmptyScreen";
import { FieldScreen } from "./FieldScreen";
import type { FriendActions } from "./Friends";
import { ListScreen } from "./ListScreen";
import { Intro, mainButton } from "./parts";
import { PastList, PastScreen } from "./Past";
import { TemperScreen } from "./TemperScreen";
import { WalkField } from "./WalkField";

/** 산책 모임: 로그인과 강아지를 확인한 뒤 고르기 → 산책 성향(처음 한 번) → 신청이나 열기 → 들판으로 이어진다. */
export function Walks() {
  const profile = useDogProfile();
  if (profile.status === "loading") return <Notice title="산책 모임을 여는 중이에요." />;
  if (profile.status === "failed") return <Notice title="강아지 정보를 불러오지 못했어요." text="새로고침해 주세요." />;
  if (profile.needsLogin) return <Notice title="로그인하고 산책 친구를 만나요." text="서울숲에서 같이 걸을 강아지를 찾아요." link={{ href: "/login?next=/walk", label: "로그인하기" }} />;
  if (!profile.dog) return <Notice title="먼저 강아지를 등록해 주세요." text="우리 아이에게 맞는 모임인지 알려 드려요." link={{ href: "/dog-profile", label: "강아지 등록하기" }} />;
  return <Flow key={profile.dog.petId} dog={profile.dog} />;
}

/** 주소의 view로 화면을 고른다. 강아지 무대는 화면이 바뀌어도 그대로 둔다. 새로 만들면 3D를 다시 불러온다. */
function Flow({ dog }: { dog: DogProfile }) {
  const params = useSearchParams();
  const mine = useMyOutfit(dog);
  const [isFieldOpen, setIsFieldOpen] = useState(false);
  const { screen, field, isWide } = useScreen(dog, params, isFieldOpen);
  return (
    <Frame isWide={isWide} isField={Boolean(field)}>
      {field && <WalkField key={`field-${field.walk.walkId}`} {...field} dog={dog} mine={mine} isOpen={isFieldOpen} onOpen={setIsFieldOpen} />}
      {/* 휴대폰에서는 들판의 강아지들이 칸에 가리지 않게, 칸들을 뺀 나머지를 모두 비운다 */}
      <div className={`flex min-w-0 items-center [grid-area:stage] ${isFieldOpen ? "invisible max-lg:h-[120px] max-lg:overflow-hidden" : ""}`}>
        <MyDogStage dog={dog} outfit={mine?.outfit} className="h-[230px] lg:h-[420px]" isPlaying={isFieldOpen} />
      </div>
      {screen}
    </Frame>
  );
}

type Screen = { screen: ReactNode; field?: { walk: ConfirmedWalk; refresh: () => Promise<void> }; isWide?: boolean };

function useScreen(dog: DogProfile, params: URLSearchParams, isFieldOpen: boolean): Screen {
  const router = useRouter();
  const { state, isBusy, loadError, error, ...api } = useWalks(dog.petId, params.toString());
  if (!state) return { screen: <Intro title={loadError ? "잠시 문제가 생겼어요." : "산책 모임을 여는 중이에요."}>{loadError}</Intro> };

  const { temper } = state;
  const walks = state.walks.filter(({ status }) => status === "open");
  const view = params.get("view");
  const walk = state.walks.find(({ walkId }) => walkId === params.get("walkId"));
  const toList = () => router.replace("/walk");
  const toField = (walkId: string) => router.replace(`/walk?view=field&walkId=${walkId}`);

  const past: PastWalk[] = [
    ...state.walks.flatMap(({ confirmed, ...one }) => (one.status !== "open" && confirmed ? [{ ...one, confirmed }] : [])),
    ...state.leftWalks.map(({ friends, ...one }) => ({ ...one, role: null, status: "left" as const, confirmed: { members: friends, leftMembers: [] } })),
  ].sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());
  if (view === "past") return { screen: <PastList walks={past} /> };
  const actionsFor = (walkId: string): FriendActions => ({
    onBlock: (memberId, onDone) => void api.block(walkId, memberId, onDone),
    onReport: (memberId, draft) => api.report(walkId, memberId, draft),
  });
  const pastWalk = view === "field" && past.find(({ walkId }) => walkId === params.get("walkId"));
  if (pastWalk) return { screen: <PastScreen key={pastWalk.walkId} walk={pastWalk} isBusy={isBusy} error={error} {...actionsFor(pastWalk.walkId)} /> };
  if (view === "field" && walk?.confirmed) {
    const { walkId, role, confirmed } = walk;
    return {
      field: { walk: { ...walk, confirmed }, refresh: api.refresh },
      screen: (
        <FieldScreen key={walkId} walk={{ ...walk, confirmed }} isFieldOpen={isFieldOpen} isBusy={isBusy} error={error} {...actionsFor(walkId)}
          onNotify={(body, onDone) => void api.notify(walkId, body, onDone)}
          onCancel={() => void (role === "host" ? api.cancel : api.leave)(walkId, toList)} />
      ),
    };
  }
  if (view === "temper") return { screen: <TemperScreen saved={temper} isBusy={isBusy} error={error} onSave={(next) => void api.saveTemper(next, toList)} /> };
  const isApplying = view === "apply" && walk && !walk.role;
  const isOpening = view === "new" && walks.every(({ role }) => role !== "host");
  if ((isApplying || isOpening) && !temper) return { screen: <TemperScreen saved={null} isBusy={isBusy} error={error} onSave={(next) => void api.saveTemper(next, () => window.scrollTo(0, 0))} /> };
  if (isApplying && temper) {
    return { screen: <ApplyScreen walk={walk} weightKg={dog.weightKg} temper={temper} isBusy={isBusy} error={error} onJoin={() => void api.join(walk.walkId, () => toField(walk.walkId))} /> };
  }
  if (isOpening && temper) {
    return {
      isWide: true,
      screen: (
        <CreateScreen weightKg={dog.weightKg} temper={temper} isBusy={isBusy} error={error} onOpen={(plan) => void api.open(plan, toField)} />
      ),
    };
  }
  return { screen: walks.length === 0 ? <EmptyScreen hasTemper={temper !== null} hasPast={past.length > 0} error={error} /> : <ListScreen dog={dog} state={{ ...state, walks }} hasPast={past.length > 0} error={error} /> };
}

const NARROW = "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)] lg:[grid-template-areas:'intro_stage_side'_'bottom_bottom_bottom'] lg:grid-rows-[minmax(0,1fr)_auto]";
/** 고를 것이 많은 모임 열기는 오른쪽을 넓게 쓴다. */
const WIDE = "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:[grid-template-areas:'intro_side'_'stage_side'] lg:grid-rows-[auto_1fr]";

/** 휴대폰의 들판은 한 화면에 꼭 맞춰서 위아래로 밀리지 않게 한다. 밀리면 아래 칸이 올라와 강아지를 덮는다. */
const FIELD = "relative max-lg:grid-rows-[auto_1fr_auto] max-lg:[grid-template-areas:'intro'_'stage'_'bottom']";

/** 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 글자 메뉴 헤더의 높이와 같다. */
function Frame({ isWide = false, isField = false, children }: { isWide?: boolean; isField?: boolean; children: ReactNode }) {
  return (
    <div className="-mt-[76px] flex flex-1 flex-col bg-personalized pt-[76px]">
      <div className={`mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 px-4 pt-4 pb-6 [grid-template-areas:'intro'_'stage'_'bottom'_'side'] sm:px-6 lg:min-h-[600px] xl:px-[120px] ${isWide ? WIDE : NARROW} ${isField ? FIELD : "max-lg:content-start"}`}>
        {children}
      </div>
    </div>
  );
}

/** 아직 시작할 수 없을 때의 안내 */
function Notice({ title, text, link }: { title: string; text?: string; link?: { href: string; label: string } }) {
  return (
    <Frame>
      <Intro title={title}>
        {text && <p>{text}</p>}
        {link && <Link href={link.href} className={`${mainButton} mt-4`}>{link.label}</Link>}
      </Intro>
    </Frame>
  );
}
