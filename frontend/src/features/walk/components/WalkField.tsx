import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";
import type { DogProfile } from "@/entities/pet/types";
import { wearProduct } from "@/entities/product/wornProduct";
import { useFriends } from "../hooks/useFriends";
import type { MyOutfit } from "../hooks/useMyOutfit";
import { useOutfits } from "../hooks/useOutfits";
import { useWalkLive } from "../hooks/useWalkLive";
import { useWeather } from "../hooks/useWeather";
import { GREETINGS, labelOf } from "../text";
import type { ConfirmedWalk } from "../types";
import { ClosetTray } from "./ClosetTray";
import { FieldActions, type FieldAction } from "./FieldActions";
import { FieldChat } from "./FieldChat";
import { createTagMover, NameTags, type Tag } from "./NameTags";
import { OutfitCard } from "./OutfitCard";
import { WeatherBadge } from "./WeatherBadge";

const APART = 0.9; // 처음 서는 자리를 가운데에서 이만큼(m) 떨어뜨린다. 동시에 들어와도 겹치지 않게

/** 들판(field) 위에 떠 있는 칸들의 자리(들판의 비율). 친구들이 그 뒤에 숨지 않게 한다. */
function findCovers(field: HTMLElement) {
  const all = field.getBoundingClientRect();
  return [...document.querySelectorAll("[data-over-field]")].map((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return { left: (left - all.left) / all.width, right: (right - all.left) / all.width, top: (top - all.top) / all.height, bottom: (bottom - all.top) / all.height };
  });
}

type Props = {
  walk: ConfirmedWalk;
  dog: DogProfile;
  /** 내 강아지가 입은 옷. 안 입었으면 null */
  mine: MyOutfit | null;
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  refresh: () => Promise<void>;
};

/**
 * 무대의 강아지를 화면 가득한 들판으로 데려가 친구들과 만나게 한다. 지금 들어와 있는 친구는 서로 움직이는 대로 보이고, 나머지는 스스로 돌아다닌다.
 * 3D를 열지 못했거나 움직임을 줄인 기기에서는 들판이 열리지 않고 무대와 채팅만 남는다.
 */
export function WalkField({ walk, dog, mine, isOpen, onOpen, refresh }: Props) {
  const { stage } = useShownStage();
  const { members } = walk.confirmed;
  const { meeting, online, outfits, lines, ...live } = useWalkLive(walk.walkId, refresh, mine?.worn ?? null);
  const clothes = useOutfits(outfits);
  const friends = useFriends(members, clothes);
  const weather = useWeather();
  const [shownTag, setShownTag] = useState<string | null>(); // 옷을 보고 있는 강아지. 내 강아지는 null
  const [isClosetOpen, setIsClosetOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tagList = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    if (!stage) return;
    let stopped = false;
    const field = box.current!;
    const angle = Math.random() * Math.PI * 2;
    const moveTags = createTagMover();
    const spot = { x: Math.sin(angle) * APART, z: Math.cos(angle) * APART };
    stage.enterField(field, {
      walk: {
        spot,
        covers: () => findCovers(field),
        onFrame: (places) => {
          meeting.frame(performance.now());
          if (tagList.current) moveTags(tagList.current, places);
        },
      },
    }).then(
      (isOut) => {
        if (stopped || !isOut) return;
        meeting.open(stage.party);
        onOpen(true);
      },
      (error: unknown) => console.error("들판을 펼치지 못했어요.", error),
    );
    return () => {
      stopped = true;
      meeting.open(null);
      stage.leaveField();
      onOpen(false);
    };
  }, [stage, onOpen, meeting]);

  useEffect(() => {
    if (isOpen) stage?.party?.setFriends(friends);
  }, [isOpen, stage, friends]);

  useEffect(() => {
    if (isOpen) stage?.party?.setWeather(weather);
  }, [isOpen, stage, weather]);

  const lineOf = (memberId: string | null) => lines.findLast((line) => line.memberId === memberId);
  const nameOf = (memberId: string) => (memberId === live.me ? dog.name : (members.find((member) => member.memberId === memberId)?.name ?? "나간 친구"));
  const tags: Tag[] = [
    { id: null, name: dog.name, imageUrl: dog.photoUrl, note: null, isOnline: live.status === "online", line: lineOf(live.me), cloth: mine?.outfit.item ?? null },
    ...members.map(({ memberId, name, imageUrl, isHost, walkGreeting }) => ({
      id: memberId, name, imageUrl, note: isHost ? "모임장" : labelOf(GREETINGS, walkGreeting), isOnline: online.has(memberId), line: lineOf(memberId), cloth: clothes[memberId]?.item ?? null,
    })),
  ];

  const shown = tags.find(({ id }) => id === shownTag);
  const closeCard = () => setShownTag(undefined);
  const actions: FieldAction[] = [
    { name: "옷 고르기", letter: "C", run: toggleCloset },
    ...(isOpen && live.status === "online" ? [{ name: "공 던지기", letter: "F", run: live.throwBall }, { name: "터그 놀이", letter: "G", run: live.tug }] : []),
  ];

  function toggleCloset() {
    if (document.pointerLockElement) document.exitPointerLock(); // 옷을 누를 수 있게 커서를 돌려준다
    setIsClosetOpen(!isClosetOpen);
  }

  return (
    <>
      <div
        ref={box}
        role="img"
        aria-label="푸른 들판에 함께 있는 우리 강아지와 친구들"
        className={`fixed inset-x-0 top-(--field-top,0px) z-0 h-(--field-height,100%) touch-pan-y transition-opacity duration-500 motion-reduce:transition-none [&_canvas]:size-full ${isOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      {isOpen && <NameTags ref={tagList} tags={tags} onShowOutfit={setShownTag} />}
      {shown?.cloth && (
        <OutfitCard key={shown.cloth.productId} dogName={shown.name} productId={shown.cloth.productId} color={shown.cloth.color} onClose={closeCard}
          onTakeOff={shown.id === null ? () => { wearProduct(null); closeCard(); } : undefined} />
      )}
      {weather && <WeatherBadge weather={weather} />}
      <FieldChat status={live.status} refused={live.refused} onSay={live.say} lines={lines} nameOf={nameOf} isFieldOpen={isOpen}
        onlineNames={members.filter(({ memberId }) => online.has(memberId)).map(({ name }) => name)}>
        <FieldActions actions={actions} />
      </FieldChat>
      {isClosetOpen && <ClosetTray dogName={dog.name} onClose={() => setIsClosetOpen(false)} />}
    </>
  );
}
