"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DogLook } from "@/entities/pet/dogLook";
import type { DogOutfit } from "./clothItem";
import { EmptyFloor } from "./EmptyFloor";
import type { CUTS } from "./groom/cuts";
import { LoadingNote } from "./LoadingNote";
import { watchNextOutfits } from "./nextOutfits";
import { offerStage, useShownStage } from "./shownStage";

/** 옷 사이즈의 판정에 맞는 몸짓: 맞음·작음·큼·확인 못 함 */
export type DogReaction = "spin" | "wriggle" | "loose" | "puzzled";
/** 음식의 냄새를 맡은 다음에 하는 것: 먹기·고개 돌리기·갸웃하기 */
export type FoodReaction = "sniff" | "refuse" | "puzzled";
/** 강아지 앞에 떨어지는 음식의 모양(animated/foods.js)과 색을 정하는 원료 */
export type FoodLook = {
  kind: "jerky" | "kibble" | "stick" | "biscuit" | "cube" | "bowl";
  tone: "chicken" | "duck" | "beef" | "salmon" | "fish" | "yellow" | "green" | "plain";
};

/** 몸 모양을 맞출 치수. 모르는 값은 null */
export type DogSize = {
  neckCm: number | null;
  chestCm: number | null;
  backCm: number | null;
  weightKg: number | null;
};

/** 미용한 모양. groom/cuts.js에 모아 둔 컷 가운데 하나 */
export type DogCut = (typeof CUTS)[keyof typeof CUTS];

export type FitPart = "neck" | "chest" | "back";
/** 끼거나 남는 부위. paint = 옷에 칠할 색. null이면 칠하지 않는다. */
export type FitMark = { part: FitPart; paint: string | null };
/** 부위마다 몸을 재는 선이 화면에서 놓인 자리(px). 목과 가슴은 위에서 아래로, 등은 꼬리에서 목으로 */
export type FitLines = Record<FitPart, [number, number][]>;

/** 들판의 땅 위 자리(m). yaw는 보는 쪽(라디안), fast는 뛰는 중인지, auto는 보호자가 아니라 놀이 때문에 옮겨 갔는지 */
export type FieldStep = { x: number; z: number; yaw: number; fast: boolean; auto?: boolean };
/** 강아지끼리 노는 놀이. dogs에서 내 강아지는 null, ago는 시작한 지 지난 시간(초, 친구가 뛰어오는 중이면 음수) */
export type FieldPlay = { id: number; kind: string; dogs: (string | null)[]; x: number; z: number; yaw: number; hand: number; ago: number };
/** 강아지의 머리 위가 화면의 어디인지. x와 y는 왼쪽 위에서 잰 비율(0~1), far는 카메라에서 떨어진 거리. 내 강아지는 id가 null이다 */
export type FieldPlace = { id: string | null; x: number; y: number; far: number; isBehind: boolean };
/** outfit은 입고 온 옷. 갈아입었을 때만 새 객체를 넘긴다. */
export type FieldFriend = { id: string; url: string; weightKg: number | null; isShy: boolean; outfit: DogOutfit | null };
/** 들판의 날씨. strength는 비와 눈의 세기(1 약함, 2 보통, 3 강함) */
export type FieldWeather = { sky: "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow"; strength: number; isDay: boolean };
/** 들판에 함께 있는 친구 강아지들. walk/party.js가 만든다. */
/** 보호자가 없는 강아지가 갈 자리와, 가서 할 몸짓(acts.js의 이름) */
export type FieldStroll = { x: number; z: number; act: string | null };
export type FieldParty = {
  setFriends(friends: FieldFriend[]): void;
  lead(id: string, step: FieldStep | null): void;
  /** 날씨를 모르면 null. 들판은 평소 모습이 된다. */
  setWeather(weather: FieldWeather | null): void;
  /** 내 강아지의 자리. 다른 강아지와 노는 동안에는 null */
  here(): FieldStep | null;
  play(play: FieldPlay): void;
  stroll(id: string, stroll: FieldStroll): void;
  /** 카메라가 보는 쪽(라디안) */
  readonly ahead: number;
  moveTo(spot: { x: number; z: number }): void;
};
/** 여럿이 있는 들판. spot은 내 강아지가 처음 서는 자리, onFrame은 그릴 때마다 불린다. covers는 들판을 가리는 칸들(화면의 비율, 0~1)이고, 친구들은 그 뒤에 서지 않는다. */
export type FieldWalk = {
  spot: { x: number; z: number };
  onFrame: (places: FieldPlace[]) => void;
  covers?: () => { left: number; right: number; top: number; bottom: number }[];
};

export type Stage = {
  load(baseUrl: string, size: DogSize, look: DogLook | null): Promise<void>;
  usualSize(): DogSize | null;
  /** 지금 나온 몸을 잰 치수(cm). 모르던 치수도 짐작한 값으로 들어 있다. */
  measured(): { neckCm: number; chestCm: number; backCm: number } | null;
  setSize(size: DogSize): void;
  setLook(look: DogLook | null): void;
  wear(outfit: DogOutfit | null): Promise<boolean>;
  groom(cut: DogCut | null): Promise<{ short: number } | null>;
  describe(): { kind: string; curl: number; mm: number };
  photograph(ids: (keyof typeof CUTS | null)[], onPicture: (id: keyof typeof CUTS | null, page: { picture: string; short: number }) => void, signal: AbortSignal): Promise<void>;
  planOutfits(outfits: DogOutfit[]): void;
  setFitMarks(marks: FitMark[], onLines: (lines: FitLines) => void): void;
  setStill(on: boolean): void;
  lend(there: HTMLElement, productId: string): void;
  comeHome(): void;
  enterField(there: HTMLElement, options?: { toys?: boolean; walk?: FieldWalk }): Promise<boolean>;
  /** 여럿이 있는 들판(walk)에 나가 있는 동안에만 있다. */
  readonly party: FieldParty | null;
  leaveField(): void;
  comeBack(): Promise<void>;
  letPet(on: boolean): void;
  enter(picture: string, turn: number): Promise<void>;
  cheer(): void;
  react(name: DogReaction): void;
  /** 다 먹거나, 그만두거나, 다른 음식을 놓으면 끝난다. */
  feed(food: FoodLook, reaction: FoodReaction): Promise<void>;
  stopFeeding(): void;
  /** 입히지 않고 만들어만 둔다. 만들지 못하면 실패한다. */
  prepare(outfit: DogOutfit): Promise<void>;
  prepareScenes(): Promise<void>;
  /** 털을 다 늘리고 가만히 서 있을 때까지. 털은 until(performance.now()의 시각)까지만 기다린다. */
  untilCalm(signal: AbortSignal, until: number): Promise<void>;
  setShow(on: boolean): void;
  /** 서비스 장면의 소품과 자세. null이면 치운다. */
  showService(name: "walk" | "vet" | "hotel" | null): Promise<void>;
  onStrands(callback: (strands: number) => void): void;
  dispose(): void;
};

type AnimatedDogViewerProps = {
  /** 화면 읽기 프로그램이 읽을 설명 */
  label: string;
  /** dog.bin이 있는 폴더 주소. "/"로 끝난다. */
  baseUrl: string;
  /** 보여주기용이다. 옷 사이즈 판정에는 쓰지 않는다. */
  size: DogSize;
  /** 사진에서 읽은 특징. 없으면 기본 강아지가 나온다. */
  look?: DogLook | null;
  /** 입힐 옷. 없으면 벗은 모습이다. 바꿀 때만 새 객체를 넘긴다. */
  outfit?: DogOutfit | null;
  /** 옷을 다 입혔거나(outfit) 벗겼을 때(null) */
  onOutfitReady?: (outfit: DogOutfit | null) => void;
  /** 옷을 입히지 못했을 때 */
  onOutfitError?: () => void;
  /** 이 컷대로 털을 자른다. null이면 원래 털. 미용을 안 하는 화면에서는 넘기지 않는다. */
  cut?: DogCut | null;
  /** 불러오는 동안 빈 받침대와 함께 보여줄 문구 */
  loadingMessage: string;
  /** 불러오지 못했을 때만 대신 보여줄 화면 */
  fallback: ReactNode;
  /** 움직이지 않고 서 있는 모습만 보여준다. */
  still?: boolean;
  onReadyChange?: (ready: boolean) => void;
  /** 이 기기에 맞춰 그리는 털 수가 바뀔 때 */
  onStrandsChange?: (strands: number) => void;
  /** 강아지를 다 불러왔을 때, 파일에 적힌 그 품종의 보통 치수를 알려 준다. */
  onUsualSize?: (size: DogSize | null) => void;
};

/** 부모 크기를 꽉 채우는 움직이는 3D 강아지. 배경은 투명하다. 감싼 요소에 data-dog-room을 적으면 강아지 크기는 그대로 두고, 칸 밖으로 나간 부분도 그 요소 안에서는 잘리지 않게 그린다. 다 나온 강아지는 BorrowedDogViewer가 잠시 빌려 갈 수 있다. */
export function AnimatedDogViewer({
  label,
  baseUrl,
  size,
  look = null,
  outfit = null,
  onOutfitReady,
  onOutfitError,
  cut,
  loadingMessage,
  fallback,
  still = false,
  onReadyChange,
  onStrandsChange,
  onUsualSize,
}: AnimatedDogViewerProps) {
  const box = useRef<HTMLDivElement>(null);
  // 어떤 강아지의 결과인지 함께 기억해서, 주소가 바뀌면 저절로 "불러오는 중"이 된다.
  const [loaded, setLoaded] = useState<{ baseUrl: string; stage: Stage } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const stage = loaded?.baseUrl === baseUrl ? loaded.stage : null;
  const ready = stage !== null;
  const shown = useShownStage();
  // 다른 칸에 빌려준 동안에는 아무것도 시키지 않는다. 돌아오면 아래 effect들이 지금 값으로 다시 맞춘다.
  const here = shown.isLent && shown.stage === stage ? null : stage;
  const failed = failedUrl === baseUrl;

  const props = { size, look, onOutfitReady, onOutfitError, onReadyChange, onStrandsChange, onUsualSize };
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    let stopped = false;
    let made: Stage | undefined;
    let stopPlans = () => {};
    // 3D 도구는 브라우저에서만 돌아가서, 화면이 뜬 뒤에 불러온다.
    import("./animated/dog-stage")
      .then(async ({ createDogStage }) => {
        if (stopped || !box.current) return;
        made = createDogStage(box.current) as Stage;
        stopPlans = watchNextOutfits((outfits) => made?.planOutfits(outfits)); // 강아지가 다 뜨기 전부터 만든다
        made.onStrands((strands) => latest.current.onStrandsChange?.(strands));
        await made.load(baseUrl, latest.current.size, latest.current.look);
        if (stopped) return;
        setFailedUrl(null);
        latest.current.onUsualSize?.(made.usualSize());
        setLoaded({ baseUrl, stage: made });
      })
      .catch(() => {
        if (stopped) return;
        made?.dispose();
        made = undefined;
        setFailedUrl(baseUrl);
      });
    return () => {
      stopped = true;
      stopPlans();
      setLoaded(null);
      made?.dispose();
    };
  }, [baseUrl]);

  useEffect(() => {
    latest.current.onReadyChange?.(ready);
  }, [ready]);

  useEffect(() => (stage ? offerStage(stage) : undefined), [stage]);

  const { neckCm, chestCm, backCm, weightKg } = size;
  useEffect(() => {
    here?.setSize({ neckCm, chestCm, backCm, weightKg });
  }, [here, neckCm, chestCm, backCm, weightKg]);

  useEffect(() => {
    here?.setLook(look);
  }, [here, look]);

  useEffect(() => {
    here?.setStill(still);
  }, [here, still]);

  useEffect(() => {
    here
      ?.wear(outfit)
      .then((isDone) => {
        if (!isDone) return; // 그사이 다른 옷을 골랐으면 알리지 않는다
        here.comeHome(); // 빌려줬던 강아지는 제 옷을 다시 입은 뒤에 보여 준다
        latest.current.onOutfitReady?.(outfit);
      })
      .catch(() => {
        here.comeHome();
        latest.current.onOutfitError?.();
      });
  }, [here, outfit]);

  useEffect(() => {
    if (cut === undefined) return;
    void here?.groom(cut);
  }, [here, cut]);

  return (
    <div className="relative size-full">
      {/* 받침대는 3D가 다 나타난 뒤(0.3초)에 치운다. 먼저 치우면 받침대가 깜빡인다. */}
      {!failed && (
        <div
          className={`pointer-events-none absolute inset-0 ${
            ready
              ? "invisible transition-[visibility] delay-300 duration-0 motion-reduce:transition-none"
              : ""
          }`}
        >
          <EmptyFloor />
        </div>
      )}
      <div
        ref={box}
        role="img"
        aria-label={label}
        aria-hidden={!ready}
        className={`absolute inset-0 ${
          ready
            ? "cursor-grab opacity-100 transition-opacity duration-300 active:cursor-grabbing motion-reduce:transition-none"
            : "pointer-events-none opacity-0"
        }`}
      />
      {failed && fallback}
      {!ready && !failed && <LoadingNote>{loadingMessage}</LoadingNote>}
      {failed && (
        <p
          role="status"
          className="absolute inset-x-0 bottom-0 text-center text-[12px] font-medium text-foreground-muted"
        >
          3D를 열지 못해 사진으로 보여드려요
        </p>
      )}
    </div>
  );
}
