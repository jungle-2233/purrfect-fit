"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { askEveryVet, fetchMyShelf, fetchPosts, sendFollowUp } from "../api";
import { consultTitle, consultTopics, dogFacts, isUrgent, QUESTION_MAX } from "../consultText";
import { useConsult } from "../hooks/useConsult";
import { PAGE, useFeed } from "../hooks/useFeed";
import { useList } from "../hooks/useList";
import { useMyConsults } from "../hooks/useMyConsults";
import { useSubmit } from "../hooks/useSubmit";
import { scrollToId } from "../scroll";
import { activeConsult, CONSULT_PATH, consultPath, findLabel, findPath, FIRST_VIEW, QUERY_MAX, todayNews } from "../text";
import type { ConsultTopic, PhotoPost } from "../types";
import { AskBar } from "./AskBar";
import { HurryCard } from "./ConsultAside";
import { ConsultIntro } from "./ConsultIntro";
import { ConsultStrip } from "./ConsultStrip";
import { ConsultTalk, LATEST_ID, SentTalk } from "./ConsultTalk";
import { ExampleDogStage } from "./ExampleDogStage";
import { Feed, FEED_ID } from "./Feed";
import { FindIntro } from "./FindIntro";
import { FoundProducts } from "./FoundProducts";
import { FriendCard } from "./FriendCard";
import { PastConsults } from "./PastConsults";
import { PhotoUpload } from "./PhotoUpload";
import { cardStyle, mainButton, softButton, TALK_WIDTH } from "./styles";
import { TodayBubble } from "./TodayBubble";
import { UploadCard } from "./UploadCard";
import { UrgentNotice } from "./UrgentNotice";

const FRIEND_COUNT = 3;
/** 넓은 화면에서 친구 사진마다의 크기와 기울기 */
const CARD_PLACES = ["xl:mt-[110px] xl:w-[215px] xl:-rotate-3", "xl:mt-5 xl:w-[180px] xl:rotate-2", "xl:mt-9 xl:w-[180px] xl:-rotate-2"];
/** 상담 중인 입력칸. 질문하면 그쪽으로 내려간다. */
const ASK_ID = "consult-ask";
/** 상담 중에는 입력칸이 위에 붙는다. 넓고 높은 화면에서는 주제까지 함께 붙어서, 주제가 입력칸 아래로 잘려 들어가지 않는다. */
const STUCK_ASK = "contents [@media(min-width:64rem)_and_(min-height:800px)]:sticky [@media(min-width:64rem)_and_(min-height:800px)]:top-0 [@media(min-width:64rem)_and_(min-height:800px)]:z-30 [@media(min-width:64rem)_and_(min-height:800px)]:flex [@media(min-width:64rem)_and_(min-height:800px)]:flex-col [@media(min-width:64rem)_and_(min-height:800px)]:gap-5 [@media(min-width:64rem)_and_(min-height:800px)]:bg-personalized [@media(min-width:64rem)_and_(min-height:800px)]:pb-3";
/** 찾는 말이 위험할 때의 병원 안내 */
const URGENT_ID = "find-urgent";
/** 홈은 강아지 양옆에 사진을 펼치고, 찾을 때는 양옆에 글이 들어간다. 상담은 홈과 같은 자리를 쓴다. */
const WIDE_GRID = "xl:-mx-24 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_372px_minmax(0,1fr)] xl:gap-3 min-[1400px]:gap-6";
/** 질문하기 전 넓은 화면: 오른쪽 칸이 맨 아래 줄까지 걸쳐서, 병원 지도를 펼쳐도 입력칸이 밀리지 않는다. 늘어난 높이는 1fr인 마지막 줄이 받는다. */
const START_GRID = "xl:-mx-24 xl:grid xl:grid-cols-[minmax(0,1fr)_372px_minmax(0,1fr)] xl:grid-rows-[auto_auto_auto_auto_1fr]";
const SIDE_GRID = "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-6";

/** 비슷한 친구를 먼저 고르고, 모자라면 가장 새 글로 채운다. */
const fetchFriends = async (dog: DogProfile | null) =>
  (await fetchPosts({ ...FIRST_VIEW, sort: dog ? "similar" : "latest" }, dog, 0, PAGE)).items.filter(({ isMine }) => !isMine).slice(0, FRIEND_COUNT);

/** 커뮤니티 첫 화면: 우리 아이가 소식을 말하고, 아래로 친구들 소식이 이어진다. 상담을 시작하면 소식 자리에 상담이 펼쳐진다. hospitals는 주변 동물병원 지도다. */
export function CommunityHome({ hospitals }: { hospitals: ReactNode }) {
  const profile = useDogProfile();
  if (profile.status === "loading") return <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">커뮤니티를 여는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="py-16 text-center text-[15px]">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  return <Home key={profile.dog?.petId} dog={profile.dog} needsLogin={profile.needsLogin} hospitals={hospitals} />;
}

function Home({ dog, needsLogin, hospitals }: { dog: DogProfile | null; needsLogin: boolean; hospitals: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  /** 주소의 consult: 없으면 홈, new면 새 상담, 그 밖에는 수의사에게 보낸 상담의 번호 */
  const consultId = params.get("consult");
  const isConsulting = consultId !== null;
  const isNew = consultId === "new";
  const finds = params.getAll("find"); // 주소의 find: 말해서 찾는 중인 것들
  const isFinding = !isConsulting && finds.length > 0;
  const isHome = !isConsulting && !isFinding;
  const isUrgentFind = isFinding && isUrgent(finds.join(" ")); // 사진은 그대로 찾고 병원 안내를 먼저 보여 준다
  const feed = useFeed(dog, finds.join(" "));
  const friends = useList(useCallback(() => fetchFriends(dog), [dog]));
  const shelf = useList(useCallback(async () => (needsLogin ? [] : fetchMyShelf()), [needsLogin]));
  const consults = useMyConsults(needsLogin);
  const consult = useConsult(dog?.petId, (items, sentId, isShown) => {
    consults.setItems(items);
    if (isShown) router.replace(consultPath(sentId), { scroll: false });
  });
  const following = useSubmit();
  const active = consults.items && activeConsult(consults.items);
  const opened = consults.items?.find((item) => item.consultId === consultId);
  const lines = isNew ? consult.turns.map(({ text }) => text) : [];
  const isStarting = isNew && lines.length === 0;
  const isTalking = lines.length > 0 || opened !== undefined;
  const isPinned = isTalking && opened?.status !== "done"; // 끝난 상담은 안내와 버튼까지 있어서, 함께 붙이면 대화를 가린다
  const inputRef = useRef<HTMLInputElement>(null);
  const example = consultTopics.find(({ topic }) => topic === consult.topic)?.example;
  // 답이 길면 물은 말이 화면 아래에 남아서, 답이 온 뒤에도 한 번 더 내려간다
  const titleRef = useFocusOnChange(`${finds.join()} ${consultId} ${lines.length} ${lines.at(-1)} ${consult.reply?.consultId} ${opened?.status}`, lines.length > 1 ? LATEST_ID : isTalking ? ASK_ID : isUrgentFind ? URGENT_ID : null);

  const name = dog?.name ?? "우리 아이";
  // 아직 모르거나 불러오지 못했으면 소식이 있다고도 없다고도 말하지 않는다
  const news = friends.items && (shelf.items || shelf.isFailed) ? todayNews(name, friends.items, shelf.items ?? []) : { title: `${name} 닮은 친구들\n구경해 볼까요?` };
  const friendCard = (at: number) => {
    const post = friends.items?.[at];
    return post && <FriendCard key={post.postId} post={post} dog={dog} className={CARD_PLACES[at]} onPick={() => void openPost(post)} />;
  };

  /** 찾는 말을 주소에 적는다. 뒤로 가면 찾기 전 화면이다. */
  function find(text: string) {
    router.push(findPath([...new Set([...finds, findLabel(text)])]), { scroll: false });
  }

  const goHome = () => router.replace("/community", { scroll: false });

  /** 새 상담을 연다. 이미 상담 중이면 주소만 바꿔서 뒤로 가면 늘 홈이다. */
  function openConsult(text?: string, topic?: ConsultTopic | null) {
    consult.reset(topic);
    if (!isNew) router[isConsulting ? "replace" : "push"](CONSULT_PATH, { scroll: false });
    if (text && dog) void consult.start(text, topic ?? null);
  }

  /** 주제만 고른다. 질문은 보호자가 입력칸에 쓴다. 상담 중이면 앞의 말을 그대로 둔다. */
  function pickTopic(topic: ConsultTopic) {
    if (lines.length > 0) consult.pick(topic);
    else openConsult(undefined, topic);
    inputRef.current?.focus();
  }

  /** 상담 중 입력칸: 증상을 더하거나, 답변이 온 상담에 추가 질문을 하거나, 새로 묻는다. */
  async function tell(text: string) {
    if (opened?.status === "answered") return following.submit(async () => consults.setItems(await sendFollowUp(opened.consultId, text)), "보내지 못했어요. 잠시 뒤에 다시 보내 주세요.");
    if (!isNew || lines.length === 0) openConsult(text, isNew ? consult.topic : null);
    else void consult.tell(text);
    return true;
  }

  async function openPost({ postId, similarBy }: PhotoPost) {
    if (scrollToId(postId)) return;
    // 아직 안 불러왔거나 조건에 가려진 글이면, 그 글이 앞쪽에 오는 조건으로 바꾼다
    await feed.change({ who: similarBy.length > 0 ? "similar" : "all", sort: "latest" });
    requestAnimationFrame(() => scrollToId(postId) || scrollToId(FEED_ID));
  }

  const facts = opened ? dogFacts(opened.pet) : dog && dogFacts({ ...dog, allergies: dog.allergies.map((allergy) => allergy.name) });
  let bubbleTitle = !isNew && !opened ? "보낸\n상담이에요" : consultTitle(consult.topic, opened?.status);
  if (needsLogin || (!dog && !opened)) bubbleTitle = `${needsLogin ? "로그인하면" : "강아지를 등록하면"}\n상담할 수 있어요`;
  const stage = isFinding ? "h-[230px] lg:h-[330px]" : "h-[230px] xl:h-[300px]";

  let placeholder = "다른 걱정도 말해 주세요";
  if (opened?.status === "answered") placeholder = "수의사에게 추가 질문을 1번 할 수 있어요";
  else if (isNew) placeholder = lines.length > 0 ? "증상을 더 말해 주세요" : example ? `예: ${example}` : "주제를 고르거나 증상을 말해 주세요";

  return (
    // 상담 중에 피드를 숨겨도 스크롤 막대가 남게 해서 강아지가 옆으로 밀리지 않는다
    <div className={`flex flex-col gap-5 lg:gap-6 ${isConsulting ? "min-h-dvh" : ""} ${isStarting ? `${START_GRID} ${active ? "" : "xl:-mt-6"}` : ""}`}>
      {isUrgentFind && <div id={URGENT_ID} className="mx-auto flex w-full max-w-[760px] scroll-mt-4 flex-col gap-5"><UrgentNotice key={finds.join()} hospitals={hospitals} /></div>}
      {!isFinding && active && <div className="flex xl:col-span-full xl:row-start-1"><ConsultStrip consult={active} /></div>}
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-5 ${isFinding ? SIDE_GRID : isStarting ? "md:grid-cols-2 xl:contents" : WIDE_GRID}`}>
        {isHome ? (
          <section aria-label="친구 사진" className="flex items-start justify-center gap-3 empty:hidden md:justify-end xl:empty:block min-[1400px]:gap-6">{friendCard(0)}{friendCard(1)}</section>
        ) : (
          <section aria-label={isConsulting ? "상담하기" : "찾은 결과"} className={`flex min-w-0 flex-col items-start gap-3.5 ${isFinding ? "lg:pt-12" : `xl:pl-24 ${isStarting ? "xl:col-start-1 xl:row-start-2" : ""}`}`}>
            {isConsulting ? (
              <><BackButton label="친구들 소식으로" onClick={goHome} />{facts && <p className="text-[14px] break-keep text-foreground-muted">{facts}</p>}</>
            ) : (
              <FindIntro finds={finds} count={feed.items?.length ?? null} hasMore={feed.hasMore} isFailed={feed.isFailed} titleRef={titleRef} onBack={goHome}
                onDrop={(dropped) => router.replace(findPath(finds.filter((item) => item !== dropped)), { scroll: false })} />
            )}
          </section>
        )}
        <div className={`flex min-w-0 flex-col items-center ${isFinding ? "lg:pt-[30px]" : "max-xl:order-first md:max-xl:col-span-2"} ${isStarting ? "xl:col-start-2 xl:row-start-2" : ""}`}>
          {!isFinding && (
            <TodayBubble dogName={name} title={news.title} detail={news.detail} titleRef={isTalking ? undefined : titleRef}
              consultTitle={isConsulting ? bubbleTitle : undefined}>
              {news.post && <button type="button" onClick={() => void openPost(news.post!)} className={mainButton}>사진 볼래</button>}
              {needsLogin && <Link href="/login?next=/community" className={softButton}>로그인하기</Link>}
              {!needsLogin && !dog && <Link href="/dog-profile" className={softButton}>강아지 등록하기</Link>}
            </TodayBubble>
          )}
          {dog ? <MyDogStage key="stage" dog={dog} className={stage} /> : <ExampleDogStage key="stage" className={stage} />}
        </div>
        {isHome && (
          <section aria-label="친구 사진과 사진 올리기" className="flex items-start justify-center gap-3 md:justify-start min-[1400px]:gap-6">
            {friendCard(2)}
            <UploadCard dogName={name} productName={shelf.items?.find(({ isPosted }) => !isPosted)?.name} />
          </section>
        )}
        {isFinding && <div className="min-w-0 lg:pt-12"><FoundProducts posts={feed.items ?? []} onLeave={feed.leave} /></div>}
        {isConsulting && !isTalking && <div className={`flex min-w-0 flex-col gap-3.5 xl:ml-auto xl:w-[300px] ${isStarting ? "xl:col-start-3 xl:row-start-2 xl:row-end-6" : ""}`}><HurryCard key={consultId} hospitals={hospitals} /></div>}
      </div>
      {isConsulting && (
        <div className={isPinned ? STUCK_ASK : "contents"}>
          <div id={ASK_ID} className={`scroll-mt-4 ${isTalking ? "sticky top-0 z-30 bg-personalized pb-2" : ""} ${isPinned ? "[@media(min-width:64rem)_and_(min-height:800px)]:static [@media(min-width:64rem)_and_(min-height:800px)]:pb-0" : ""} ${isStarting ? "xl:col-span-full xl:row-start-3 xl:mx-auto xl:w-[calc(100%-632px)]" : ""}`}>
            {isTalking && <div className={`mx-auto w-full ${TALK_WIDTH}`}><BackButton label="상담 처음으로" onClick={() => openConsult()} /></div>}
            <AskBar key="consult" isWide={isTalking} inputRef={inputRef} label={opened?.status === "answered" ? "추가 질문하기" : "증상 말하기"} onSend={tell} placeholder={placeholder}
              note={following.error ?? "진단이나 처방이 아닌 상담이에요. 답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요."}
              maxLength={Math.max(0, QUESTION_MAX - (lines.length > 0 ? lines.join("\n").length + 1 : 0))} isDisabled={(!dog && !opened) || consult.isAsking || consult.isSending || following.isSaving} />
          </div>
          <div className={`flex flex-col ${isStarting ? "xl:col-span-full xl:row-start-4 xl:mx-auto xl:w-[calc(100%-632px)]" : ""}`}>
            <ConsultIntro dog={dog} needsLogin={needsLogin} path={consultPath(consultId)} topic={opened ? opened.topic : consult.topic} status={opened?.status}
              isBusy={consult.isAsking || consult.isSending} onPickTopic={pickTopic} onRestart={() => openConsult()} />
            {isStarting && <PastConsults consults={consults.items} isFailed={consults.isFailed} />}
          </div>
        </div>
      )}
      {!isConsulting && (
        <AskBar key="home" photoHref={findPath(finds, true)} label={`${name}에게 말하기`} onSend={find}
          placeholder={isFinding ? "더 좁혀 볼까요? 예: 우비만 보여줘" : `보고 싶은 사진을 ${name}에게 말해 주세요`}
          maxLength={Math.max(0, QUERY_MAX - (isFinding ? finds.join(" ").length + 1 : 0))} />
      )}
      {isFinding && (
        <p className="-mt-2 text-center text-[13px] break-keep text-foreground-muted">
          아픈 곳이 있으면 <button type="button" onClick={() => openConsult()} className="min-h-11 cursor-pointer font-bold text-brand underline">AI 건강 상담</button>에서 물어봐 주세요
        </p>
      )}
      {isHome && (
        <div className="-mt-2 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => find("산책 옷")} className={softButton}>산책 옷 입은 사진 보여줘</button>
          <button type="button" onClick={() => openConsult()} className={softButton}>AI 건강 상담할래</button>
        </div>
      )}
      {isConsulting && (
        <>
          {lines.length > 0 ? <ConsultTalk consult={consult} sent={consults.items ?? []} newsRef={titleRef} hospitals={hospitals} />
            : opened ? <SentTalk consult={opened} newsRef={titleRef} onAskEveryone={async () => consults.setItems(await askEveryVet(opened.consultId))} hospitals={hospitals} />
            : !isNew && !needsLogin && <MissingConsult isLoading={!consults.items && !consults.isFailed} isFailed={consults.isFailed} />}
        </>
      )}
      {!isConsulting && (
        <Feed feed={feed} dog={dog} needsLogin={needsLogin} isFinding={isFinding}
          onReported={(id) => friends.setItems((posts) => posts && posts.filter(({ postId }) => postId !== id))} />
      )}
      {/* 주소에 write=photo가 있으면 새 글 쓰기 창을 연다. 뒤로 가기로도 닫힌다. */}
      {params.get("write") === "photo" && <PhotoUpload dog={dog} needsLogin={needsLogin} onClose={() => router.replace(findPath(finds), { scroll: false })} />}
    </div>
  );
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-brand hover:underline">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
      {label}
    </button>
  );
}

/** 주소의 상담을 아직 못 불러왔거나 찾지 못했을 때 */
function MissingConsult({ isLoading, isFailed }: { isLoading: boolean; isFailed: boolean }) {
  if (isLoading) return <p role="status" className={`text-[15px] text-foreground-muted ${cardStyle}`}>상담을 불러오는 중이에요.</p>;
  return <p role="alert" className={`text-[15px] break-keep ${cardStyle}`}>{isFailed ? "상담을 불러오지 못했어요. 새로고침해 주세요." : "이 상담을 찾지 못했어요. 새로 물어봐 주세요."}</p>;
}

/** 상태가 바뀌면 새 제목으로 초점을 옮긴다. scrollId가 있으면 그 칸이 맨 위에 오게 내린다. 처음 열 때는 옮기지 않는다. */
function useFocusOnChange(state: string, scrollId: string | null) {
  const ref = useRef<HTMLHeadingElement>(null);
  const before = useRef(state);
  useEffect(() => {
    if (before.current === state) return;
    before.current = state;
    ref.current?.focus({ preventScroll: scrollId !== null });
    if (scrollId) scrollToId(scrollId);
  }, [state, scrollId]);
  return ref;
}
