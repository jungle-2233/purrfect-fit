"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { askEveryVet, fetchMyConsults, fetchPosts } from "../api";
import { useFeed } from "../hooks/useFeed";
import { useList } from "../hooks/useList";
import { scrollToId } from "../scroll";
import { ALL_POSTS, similarReason, waitingConsult, WRITE_PATH } from "../text";
import { AskBar } from "./AskBar";
import { ConsultCard } from "./ConsultCard";
import { ExampleDogStage } from "./ExampleDogStage";
import { Feed, FEED_ID } from "./Feed";
import { PhotoLinks } from "./PhotoLinks";
import { PhotoUpload } from "./PhotoUpload";
import { mainButton, softButton } from "./styles";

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

/** 커뮤니티 첫 화면: 우리 아이와 상담 아래로 친구들 소식이 이어진다. */
export function CommunityHome() {
  const profile = useDogProfile();
  if (profile.status === "loading") return <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">커뮤니티를 여는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="py-16 text-center text-[15px]">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  return <Home key={profile.dog?.petId} dog={profile.dog} needsLogin={profile.needsLogin} />;
}

function Home({ dog, needsLogin }: { dog: DogProfile | null; needsLogin: boolean }) {
  const feed = useFeed(dog);
  const friends = useList(useCallback(() => fetchFriends(dog), [dog]));
  const consults = useList(useCallback(async () => (needsLogin ? [] : fetchMyConsults()), [needsLogin]));
  const waiting = consults.items && waitingConsult(consults.items);

  let intro = "비슷한 친구들만 골라서 볼 수도 있어요.";
  if (needsLogin) intro = "로그인하면 비슷한 친구들만 골라서 볼 수 있어요.";
  else if (!dog) intro = "강아지를 등록하면 비슷한 친구들만 골라서 볼 수 있어요.";

  function search(query: string) {
    void feed.change({ ...ALL_POSTS, query });
    scrollToId(FEED_ID);
  }

  async function openPost(postId: string) {
    if (scrollToId(postId)) return;
    await feed.change(ALL_POSTS); // 조건에 가려진 글이면 조건을 지우고 찾는다
    requestAnimationFrame(() => scrollToId(postId) || scrollToId(FEED_ID));
  }

  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-6">
        <section aria-label="커뮤니티 시작하기" className="flex flex-col items-start gap-3.5 lg:pt-12">
          <h1 className="text-[28px] leading-[1.3] font-bold tracking-[-0.035em] break-keep lg:text-[34px]">
            {dog?.name ?? "우리 아이"} 닮은 친구들<br />구경해 볼까요?
          </h1>
          <p className="text-[15px] leading-[1.55] break-keep text-foreground-muted">{intro}</p>
          <div className="flex flex-wrap gap-2.5 lg:flex-col lg:items-start">
            <button type="button" onClick={() => search("산책 옷 입은 사진")} className={softButton}>산책 옷 입은 사진 보여줘</button>
            <Link href={WRITE_PATH} scroll={false} className={softButton}>사진 올릴래</Link>
            {/* 아직 만들지 않은 화면이라 미리 불러오지 않는다. 화면이 생기면 prefetch를 지운다. */}
            <Link prefetch={false} href="/community/consults/new" className={mainButton}>수의사 상담할래</Link>
          </div>
        </section>
        <div className="min-w-0 lg:py-[30px]">
          {dog ? <MyDogStage dog={dog} className={STAGE} /> : <ExampleDogStage className={STAGE} />}
        </div>
        {waiting && (
          <aside aria-label="진행 중인 상담" className="lg:pt-12">
            <ConsultCard key={waiting.consultId} consult={waiting}
              onAskEveryone={async () => consults.setItems(await askEveryVet(waiting.consultId))} />
          </aside>
        )}
      </div>
      {/* 불러오기 전에도 자리를 남겨 아래가 밀리지 않게 한다. 실패하면 피드가 알려 준다. */}
      <div className="md:min-h-[88px]">{friends.items && <PhotoLinks posts={friends.items} onPick={(postId) => void openPost(postId)} />}</div>
      <AskBar onSearch={search} />
      <Feed feed={feed} dog={dog} needsLogin={needsLogin} />
      <Suspense><WriteDialog dog={dog} needsLogin={needsLogin} /></Suspense>
    </div>
  );
}

/** 주소에 write=photo가 있으면 새 글 쓰기 창을 연다. 뒤로 가기로도 닫힌다. */
function WriteDialog(props: { dog: DogProfile | null; needsLogin: boolean }) {
  const router = useRouter();
  if (useSearchParams().get("write") !== "photo") return null;
  return <PhotoUpload {...props} onClose={() => router.replace("/community", { scroll: false })} />;
}
