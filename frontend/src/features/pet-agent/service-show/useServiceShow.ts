import { useEffect, useRef, useState } from "react";
import type { Stage } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { fetchClothFolder } from "@/components/dog-3d/productClothes";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { createFitter } from "./fitOutfit";
import { SERVICES } from "./services";

const CALM_MS = 7000; // 털을 늘리느라 바쁜 처음 몇 초를 기다리는 시간. 옷을 만드는 시간까지 더해서 길어도 이만큼이다
const FIRST_WAIT_MS = 600; // 준비가 끝난 뒤 첫 옷을 입을 때까지. 준비하는 몇 초 동안은 평소 모습으로 서 있다
const STAND_MS = 700; // 엎드려 있다가 일어나는 시간
const DRESSED_MS = 500; // 옷을 입은 뒤 뛰거나 걷기 시작할 때까지

/** 장면마다 입을 옷을 미리 받는다. 못 받은 옷은 건너뛴다. */
async function loadOutfits(): Promise<Record<string, DogOutfit[]>> {
  const all = await Promise.all(SERVICES.map(async ({ id, looks }) => {
    const outfits = await Promise.all(looks.map(async (folder) => {
      const cloth = await fetchClothFolder(folder).catch(() => null);
      return cloth ? [{ ...cloth, sizeLabel: cloth.item.sizes[0].sizeLabel }] : [];
    }));
    return [id, outfits.flat()] as const;
  }));
  return Object.fromEntries(all);
}

export type ServiceShow = {
  /** 지금 장면에서 입을 옷. 쉬는 중이거나 옷을 안 입는 장면이면 null */
  outfit: DogOutfit | null;
  /** 강아지가 옷을 다 입었거나(그 옷) 벗었을 때(null), 못 입었을 때(입으려던 옷) 부른다 */
  onDone(outfit: DogOutfit | null): void;
};

type Show = {
  stage: Stage;
  outfits: Record<string, DogOutfit[]>;
  /** 옷을 갈아입힌다. 다 입으면 끝난다. */
  wear: (outfit: DogOutfit | null) => Promise<void>;
  signal: AbortSignal;
};

/** 장면을 차례로 되풀이한다. 그만두면(signal) 다음 차례로 넘어가지 않는다. */
async function play({ stage, outfits, wear, signal }: Show) {
  const wait = (ms: number) => new Promise<void>((done) => {
    const end = () => { clearTimeout(timer); signal.removeEventListener("abort", end); done(); };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end);
  });
  const fit = createFitter(() => stage.measured());
  const calmUntil = performance.now() + CALM_MS;
  // 입을 옷을 먼저 다 만들어 둔다. 입히면서 만들면 그동안 앞의 옷을 입은 채로 멈춰 있는다
  const ready = new Set<DogOutfit>();
  for (const outfit of Object.values(outfits).flat()) {
    if (signal.aborted) return;
    await stage.prepare(fit(outfit)).then(() => ready.add(outfit), () => {}); // 못 만든 옷은 건너뛴다
  }
  await stage.prepareScenes().catch(() => {}); // 못 해도 장면은 나온다
  await stage.untilCalm(signal, calmUntil);
  if (signal.aborted) return;
  stage.setShow(true);
  await wait(FIRST_WAIT_MS);
  for (let index = 0; !signal.aborted; index = (index + 1) % SERVICES.length) {
    const { id, scene, seconds } = SERVICES[index];
    const looks = outfits[id].filter((outfit) => ready.has(outfit));
    if (!scene) {
      void stage.showService(null);
      await wait(STAND_MS);
    }
    for (const look of looks) {
      const outfit = fit(look);
      await stage.prepare(outfit).catch(() => {}); // 그사이 치수가 바뀌었으면 다시 만든다
      if (signal.aborted) return;
      await wear(outfit); // 가만히 서 있을 때 갈아입힌다
      if (signal.aborted) return;
      await wait(DRESSED_MS);
      if (scene || signal.aborted) continue;
      stage.cheer(); // 새 옷을 입을 때마다 신나서 방방 뛴다
      await wait(seconds * 1000);
    }
    if (!scene || signal.aborted) continue;
    void stage.showService(scene);
    if (looks.length === 0) await wear(null);
    await wait(seconds * 1000);
  }
}

/** 강아지가 서비스 장면을 차례로 보여 준다. isOn이 꺼지면 평소 모습으로 돌아간다. */
export function useServiceShow(isOn: boolean): ServiceShow {
  const { stage, isLent } = useShownStage();
  const [outfits, setOutfits] = useState<Record<string, DogOutfit[]> | null>(null);
  const [outfit, setOutfit] = useState<DogOutfit | null>(null);
  const waiting = useRef<{ outfit: DogOutfit | null; go: () => void } | null>(null);
  const isPlaying = isOn && !isLent;

  useEffect(() => {
    if (!isOn || outfits) return;
    let ignore = false;
    loadOutfits().then((loaded) => { if (!ignore) setOutfits(loaded); });
    return () => { ignore = true; };
  }, [isOn, outfits]);

  useEffect(() => {
    if (!isPlaying || !stage || !outfits) return;
    const stopping = new AbortController();
    let worn: DogOutfit | null = null;
    const wear = (next: DogOutfit | null) => {
      if (next === worn) return Promise.resolve();
      worn = next;
      return new Promise<void>((go) => {
        waiting.current = { outfit: next, go };
        stopping.signal.addEventListener("abort", () => go(), { once: true });
        setOutfit(next);
      });
    };
    void play({ stage, outfits, wear, signal: stopping.signal });
    return () => {
      stopping.abort();
      waiting.current = null;
      setOutfit(null);
      stage.setShow(false);
      void stage.showService(null);
    };
  }, [isPlaying, stage, outfits]);

  return {
    outfit,
    onDone(done) {
      if (waiting.current?.outfit !== done) return;
      waiting.current.go();
      waiting.current = null;
    },
  };
}
