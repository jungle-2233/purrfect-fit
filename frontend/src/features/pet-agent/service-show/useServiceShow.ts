import { useEffect, useState } from "react";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { fetchClothFolder } from "@/components/dog-3d/productClothes";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { SERVICES } from "./services";

const FIRST_WAIT_MS = 1200; // 강아지가 나온 뒤 첫 장면까지
const CHEER_WAIT_MS = 450; // 엎드려 있었으면 일어날 때까지

/** 장면마다 입을 옷을 미리 받는다. 못 받은 옷은 건너뛴다. */
async function loadOutfits(): Promise<Record<string, DogOutfit[]>> {
  const all = await Promise.all(SERVICES.map(async ({ id, looks }) => {
    const outfits = await Promise.all(looks.map(async ([folder, size]) => {
      const cloth = await fetchClothFolder(folder).catch(() => null);
      return cloth ? [{ ...cloth, sizeLabel: size }] : [];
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

/**
 * 강아지가 서비스 장면을 차례로 보여 준다. isOn이 꺼지면 평소 모습으로 돌아간다.
 * 처음 입는 옷은 만드는 데 시간이 걸려서, 다 입은 때부터 장면의 시간을 센다.
 */
export function useServiceShow(isOn: boolean): ServiceShow {
  const { stage, isLent } = useShownStage();
  const [outfits, setOutfits] = useState<Record<string, DogOutfit[]> | null>(null);
  const [step, setStep] = useState<{ index: number; look: number } | null>(null);
  const [done, setDone] = useState<DogOutfit | null>(null);
  const isPlaying = isOn && stage !== null && !isLent && outfits !== null;

  useEffect(() => {
    if (!isOn || outfits) return;
    let ignore = false;
    loadOutfits().then((loaded) => { if (!ignore) setOutfits(loaded); });
    return () => { ignore = true; };
  }, [isOn, outfits]);

  const service = isPlaying && step ? SERVICES[step.index] : null;
  const looks = service && outfits ? outfits[service.id] : null;
  const look = step?.look ?? 0;
  const outfit = looks?.[look] ?? null;
  const isDressed = outfit === null || done === outfit;

  useEffect(() => {
    if (!isPlaying || !isDressed) return;
    const wait = step === null ? FIRST_WAIT_MS : (SERVICES[step.index].seconds * 1000) / Math.max(1, looks?.length ?? 1);
    const timer = setTimeout(() => setStep((now) => {
      if (now === null) return { index: 0, look: 0 };
      return now.look + 1 < (looks?.length ?? 0) ? { ...now, look: now.look + 1 } : { index: (now.index + 1) % SERVICES.length, look: 0 };
    }), wait);
    return () => clearTimeout(timer);
  }, [isPlaying, isDressed, step, looks]);

  const scene = service?.scene ?? null;
  const isDressing = service?.id === "dress";
  useEffect(() => {
    if (!stage) return;
    void stage.showService(scene);
  }, [stage, scene]);
  useEffect(() => {
    if (!stage || !isDressing || !isDressed) return;
    const timer = setTimeout(() => stage.cheer(), CHEER_WAIT_MS); // 갈아입을 때마다 신나서 방방 뛴다
    return () => clearTimeout(timer);
  }, [stage, isDressing, isDressed, look]);

  return { outfit, onDone: setDone };
}
