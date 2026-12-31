"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { askEveryVet, fetchMyConsults, fetchPosts, playVet, sendFollowUp } from "../api";
import { intentOf, QUESTION_MAX, topicOf } from "../consultText";
import { useConsult } from "../hooks/useConsult";
import { useFeed } from "../hooks/useFeed";
import { useList } from "../hooks/useList";
import { useSubmit } from "../hooks/useSubmit";
import { scrollToId } from "../scroll";
import { activeConsult, ALL_POSTS, CONSULT_PATH, consultPath, similarReason, WRITE_PATH } from "../text";
import type { ConsultTopic } from "../types";
import { AskBar } from "./AskBar";
import { ConsultAside } from "./ConsultAside";
import { ConsultCard } from "./ConsultCard";
import { ConsultIntro } from "./ConsultIntro";
import { ConsultProgress } from "./ConsultProgress";
import { ExampleDogStage } from "./ExampleDogStage";
import { Feed, FEED_ID } from "./Feed";
import { PhotoLinks } from "./PhotoLinks";
import { PhotoUpload } from "./PhotoUpload";
import { cardStyle, homeTitle, mainButton, softButton } from "./styles";

const STAGE = "h-[230px] lg:h-[380px]";
const FRIEND_COUNT = 3;
/** 이만큼의 최근 글 가운데 비슷한 친구를 먼저 고른다. 피드가 처음 불러오는 글 수와 같아, 누르면 늘 그 글로 내려갈 수 있다. */
const RECENT = 5;

async function fetchFriends(dog: DogProfile | null) {
  const { items } = await fetchPosts(ALL_POSTS, dog, 0, RECENT);
  const others = items.filter(({ isMine }) => !isMine);
  const isSimilar = (post: (typeof items)[number]) => similarReason(dog, post) !== null;
  return [...others.filter(isSimilar), ...others.filter((post) => !isSimilar(post))].slice(0, FRIEND_COUNT);
}

/** 커뮤니티 첫 화면: 우리 아이와 상담 아래로 친구들 소식이 이어진다. 상담을 시작하면 강아지는 그대로 두고 양옆만 바뀐다. */
export function CommunityHome() {
  const profile = useDogProfile();
  if (profile.status === "loading") return <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">커뮤니티를 여는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="py-16 text-center text-[15px]">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  return <Home key={profile.dog?.petId} dog={profile.dog} needsLogin={profile.needsLogin} />;
}

function Home({ dog, needsLogin }: { dog: DogProfile | null; needsLogin: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  /** 주소의 consult: 없으면 홈, new면 새 상담, 그 밖에는 수의사에게 보낸 상담의 번호 */
  const consultId = params.get("consult");
  const isConsulting = consultId !== null;
  const isNew = consultId === "new";
  const feed = useFeed(dog);
  const friends = useList(useCallback(() => fetchFriends(dog), [dog]));
  const consults = useList(useCallback(async () => (needsLogin ? [] : fetchMyConsults()), [needsLogin]));
  const consult = useConsult((items, sentId, isShown) => {
    consults.setItems(items);
    if (isShown) router.replace(consultPath(sentId), { scroll: false });
  });
  const following = useSubmit();
  const [isInfoAsked, setIsInfoAsked] = useState(false);
  const active = consults.items && activeConsult(consults.items);
  const opened = consults.items?.find((item) => item.consultId === consultId);
  const lines = isNew ? consult.lines : [];
  const titleRef = useFocusOnChange(`${consultId} ${lines.length} ${lines.at(-1)} ${opened?.status}`);

  let intro = "비슷한 친구들만 골라서 볼 수도 있어요.";
  if (needsLogin) intro = "로그인하면 비슷한 친구들만 골라서 볼 수 있어요.";
  else if (!dog) intro = "강아지를 등록하면 비슷한 친구들만 골라서 볼 수 있어요.";

  function search(query: string) {
    void feed.change({ ...ALL_POSTS, query });
    scrollToId(FEED_ID);
  }

  /** 홈에서 쓴 말을 상담이나 사진 찾기로 잇는다. */
  function hear(text: string) {
    const intent = intentOf(text);
    setIsInfoAsked(intent === "info");
    if (intent === "photo") search(text);
    if (intent === "consult") openConsult(text);
  }

  /** 새 상담을 연다. 이미 상담 중이면 주소만 바꿔서 뒤로 가면 늘 홈이다. */
  function openConsult(text?: string, topic?: ConsultTopic) {
    consult.reset();
    if (!isNew) router[isConsulting ? "replace" : "push"](CONSULT_PATH, { scroll: false });
    if (text && dog) void consult.start(text, topic);
  }

  /** 상담 중 입력칸: 증상을 더하거나, 답변이 온 상담에 추가 질문을 하거나, 새로 묻는다. */
  async function tell(text: string) {
    if (opened?.status === "answered") return following.submit(async () => consults.setItems(await sendFollowUp(opened.consultId, text)), "보내지 못했어요. 잠시 뒤에 다시 보내 주세요.");
    if (isNew && lines.length > 0) void consult.tell(text);
    else openConsult(text);
    return true;
  }

  async function openPost(postId: string) {
    if (scrollToId(postId)) return;
    await feed.change(ALL_POSTS); // 조건에 가려진 글이면 조건을 지우고 찾는다
    requestAnimationFrame(() => scrollToId(postId) || scrollToId(FEED_ID));
  }

  const activeCard = active && (
    <ConsultCard key={active.consultId} consult={active}
      onAskEveryone={async () => consults.setItems(await askEveryVet(active.consultId))} />
  );

  let placeholder = "다른 걱정도 말해 주세요";
  if (opened?.status === "answered") placeholder = "수의사에게 추가 질문을 1번 할 수 있어요";
  else if (isNew) placeholder = lines.length > 0 ? "증상을 더 말해 주세요" : "주제를 고르거나 증상을 말해 주세요";

  return (
    // 상담 중에 피드를 숨겨도 스크롤 막대가 남게 해서 강아지가 옆으로 밀리지 않는다
    <div className={`flex flex-col gap-5 lg:gap-6 ${isConsulting ? "lg:min-h-dvh" : ""}`}>
      {/* 넓은 화면은 높이를 고정해서 양옆 내용이 길어져도 강아지와 입력칸이 움직이지 않는다 */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:h-[440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-6">
        <section aria-label={isConsulting ? "상담하기" : "커뮤니티 시작하기"} className="flex flex-col items-start gap-3.5 lg:pt-12">
          {isConsulting ? (
            <ConsultIntro dog={dog} needsLogin={needsLogin} path={consultPath(consultId)} titleRef={opened ? undefined : titleRef}
              question={opened ? opened.title.split("\n").at(-1) : lines.at(-1)} topic={opened ? topicOf(opened.title) : consult.topic} status={opened?.status}
              isBusy={consult.isAsking || consult.isSending} onPickTopic={(topic, question) => openConsult(question, topic)} onRestart={() => openConsult()}
              onBack={() => router.replace("/community", { scroll: false })} />
          ) : (
            <>
              <h1 ref={titleRef} tabIndex={-1} className={homeTitle}>{dog?.name ?? "우리 아이"} 닮은 친구들<br />구경해 볼까요?</h1>
              <p className="text-[15px] leading-[1.55] break-keep text-foreground-muted">{intro}</p>
              <div className="flex flex-wrap gap-2.5 lg:flex-col lg:items-start">
                <button type="button" onClick={() => search("산책 옷 입은 사진")} className={softButton}>산책 옷 입은 사진 보여줘</button>
                <Link href={WRITE_PATH} scroll={false} className={softButton}>사진 올릴래</Link>
                <button type="button" onClick={() => openConsult()} className={mainButton}>AI 건강 상담할래</button>
              </div>
            </>
          )}
        </section>
        <div className="min-w-0 lg:py-[30px]">
          {dog ? <MyDogStage dog={dog} className={STAGE} /> : <ExampleDogStage className={STAGE} />}
        </div>
        {isConsulting ? (
          <aside aria-label="상담 답변" className="lg:pt-12">
            {/* 길면 입력칸을 가리지 않고 이 칸 안에서 내려 본다 */}
            <div className="flex flex-col gap-3.5 lg:max-h-[512px] lg:overflow-y-auto lg:rounded-[22px] lg:[scrollbar-width:thin]">
              {isNew ? <ConsultAside dog={dog} consult={consult}>{activeCard}</ConsultAside>
                : opened ? (
                  <ConsultProgress consult={opened} newsRef={titleRef}
                    onPlayVet={async () => consults.setItems(await playVet(opened.consultId))} />
                ) : !needsLogin && <MissingConsult isLoading={!consults.items && !consults.isFailed} isFailed={consults.isFailed} />}
            </div>
          </aside>
        ) : activeCard && <aside aria-label="진행 중인 상담" className="lg:pt-12">{activeCard}</aside>}
      </div>
      {/* 불러오기 전이나 상담 중에도 자리를 남겨 입력칸이 밀리지 않게 한다. 실패하면 피드가 알려 준다. */}
      <div className={`md:min-h-[88px] ${isConsulting ? "max-lg:hidden" : ""}`}>{!isConsulting && friends.items && <PhotoLinks posts={friends.items} onPick={(postId) => void openPost(postId)} />}</div>
      {isConsulting ? (
        <AskBar key="consult" label={opened?.status === "answered" ? "추가 질문하기" : "증상 말하기"} onSend={tell} placeholder={placeholder}
          note={following.error ?? "진단이나 처방이 아닌 상담이에요. 답변까지 시간이 걸릴 수 있어요. 응급이면 24시간 동물병원에 연락하세요."}
          maxLength={Math.max(0, QUESTION_MAX - (lines.length > 0 ? lines.join("\n").length + 1 : 0))} isDisabled={(!dog && !opened) || consult.isAsking || consult.isSending || following.isSaving} />
      ) : (
        <AskBar key="home" hasPhotoButton label="말하기" placeholder="보고 싶은 옷, 걱정되는 증상, 궁금한 정보를 말해 주세요" maxLength={100} onSend={hear}
          note={isInfoAsked ? "정보 글은 아직 준비 중이에요. 증상이 걱정되면 상담으로 물어봐 주세요." : "사진은 올리기로, 증상은 AI 건강 상담으로, 궁금한 건 정보 글로 바로 이어져요."} />
      )}
      {!isConsulting && (
        <Feed feed={feed} dog={dog} needsLogin={needsLogin}
          onReported={(id) => friends.setItems((posts) => posts && posts.filter(({ postId }) => postId !== id))} />
      )}
      {/* 주소에 write=photo가 있으면 새 글 쓰기 창을 연다. 뒤로 가기로도 닫힌다. */}
      {params.get("write") === "photo" && <PhotoUpload dog={dog} needsLogin={needsLogin} onClose={() => router.replace("/community", { scroll: false })} />}
    </div>
  );
}

/** 주소의 상담을 아직 못 불러왔거나 찾지 못했을 때의 오른쪽 */
function MissingConsult({ isLoading, isFailed }: { isLoading: boolean; isFailed: boolean }) {
  if (isLoading) return <p role="status" className={`text-[15px] text-foreground-muted ${cardStyle}`}>상담을 불러오는 중이에요.</p>;
  return <p role="alert" className={`text-[15px] break-keep ${cardStyle}`}>{isFailed ? "상담을 불러오지 못했어요. 새로고침해 주세요." : "이 상담을 찾지 못했어요. 새로 물어봐 주세요."}</p>;
}

/** 상태가 바뀌면 새 제목으로 초점을 옮긴다. 처음 열 때는 옮기지 않는다. */
function useFocusOnChange(state: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  const before = useRef(state);
  useEffect(() => {
    if (before.current === state) return;
    before.current = state;
    ref.current?.focus();
  }, [state]);
  return ref;
}
