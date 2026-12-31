import { useEffect, useMemo, useState } from "react";
import type { Stage } from "@/components/dog-3d/AnimatedDogViewer";
import { CUTS } from "@/components/dog-3d/groom/cuts";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { cutsFor, type CutId } from "./cutsFor";

const TOO_SHORT = 0.22; // 모양을 채우지 못한 털이 이보다 많으면 컷이 잘 드러나지 않는다. 짧게 다듬은 포메라니안의 컷도 이보다 적다

type Picture = { picture: string; short: number };
type Card = { id: CutId | null; name: string; about: string; /** 아직 찍는 중이면 undefined */ picture?: string };

/** 무대의 강아지에게 맞는 컷과, 그 강아지가 컷을 한 그림. 그림은 찍는 대로 하나씩 채워진다. */
export function useCuts(breed: string | null) {
  const { stage } = useShownStage();
  const choice = useMemo(() => stage && cutsFor(stage.describe(), breed), [stage, breed]);
  const [album, setAlbum] = useState<{ of: Stage | null; pictures: Map<CutId | null, Picture> }>({ of: null, pictures: new Map() });

  useEffect(() => {
    if (!stage || !choice?.ids.length) return;
    const stop = new AbortController();
    const add = (id: CutId | null, picture: Picture) =>
      setAlbum((now) => ({ of: stage, pictures: new Map(now.of === stage ? now.pictures : []).set(id, picture) }));
    stage.photograph([null, ...choice.ids], add, stop.signal).catch(() => {}); // 못 찍어도 이름으로 고를 수 있다
    return () => stop.abort();
  }, [stage, choice]);

  const pictures = album.of === stage ? album.pictures : new Map<CutId | null, Picture>();
  const isShort = (id: CutId) => (pictures.get(id)?.short ?? 0) > TOO_SHORT;
  const ids = choice?.ids ?? [];
  const later = ids.filter(isShort).map((id) => CUTS[id].name);
  const hasCuts = ids.length > later.length;
  const cards: Card[] = [
    { id: null, name: "원래 모습", about: "지금 털 그대로", picture: pictures.get(null)?.picture },
    ...ids.filter((id) => !isShort(id)).map((id) => ({ id, name: CUTS[id].name, about: CUTS[id].note, picture: pictures.get(id)?.picture })),
  ];
  return {
    cards: hasCuts ? cards : [],
    /** 왜 이 컷들인지, 또는 왜 없는지 */
    note: !choice ? "털을 살펴보고 있어요." : hasCuts || !later.length ? choice.note : "지금은 털이 짧아요.",
    /** 털이 더 자라야 하는 컷의 이름 */
    later,
  };
}
