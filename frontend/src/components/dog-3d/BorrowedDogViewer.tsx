"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FitLines, FitMark, Stage } from "./AnimatedDogViewer";
import type { DogOutfit } from "./clothItem";
import { LoadingNote } from "./LoadingNote";
import { borrowStage } from "./shownStage";

type BorrowedDogViewerProps = {
  /** 빌려 올 강아지. useShownStage가 준다. */
  stage: Stage;
  /** 화면 읽기 프로그램이 읽을 설명 */
  label: string;
  /** 입힐 옷. 바꿀 때만 새 객체를 넘긴다. */
  outfit: DogOutfit;
  /** 옷을 다 입혔을 때 */
  onOutfitReady: (outfit: DogOutfit) => void;
  /** 옷을 입히지 못했을 때 */
  onOutfitError: () => void;
  /** 옷에 표시할 부위. 판정은 부르는 쪽이 한다. 바꿀 때만 새 배열을 넘긴다. */
  fitMarks: FitMark[];
  /** fitMarks가 있는 동안, 그릴 때마다 선의 자리를 알려 준다. */
  onFitLines: (lines: FitLines) => void;
  /** 처음 입힐 옷이 아직 만들어지지 않았을 때 보여줄 문구 */
  loadingMessage: string;
};

/** 화면에 이미 나와 있는 3D 강아지를 이 칸으로 옮겨 와, 옷을 입고 가만히 선 모습을 보여준다. 새로 불러오지 않아 바로 보인다. 사라지면 돌려준다. */
export function BorrowedDogViewer({
  stage,
  label,
  outfit,
  onOutfitReady,
  onOutfitError,
  fitMarks,
  onFitLines,
  loadingMessage,
}: BorrowedDogViewerProps) {
  const box = useRef<HTMLDivElement>(null);
  const [isDressed, setIsDressed] = useState(false);
  const props = { outfit, onOutfitReady, onOutfitError, onFitLines };
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  // 칸이 화면에 처음 나타날 때 강아지도 함께 있어야 해서 useLayoutEffect로 옮긴다.
  useLayoutEffect(() => {
    stage.lend(box.current!, latest.current.outfit.item.productId);
    return borrowStage(stage);
  }, [stage]);

  useLayoutEffect(() => {
    stage
      .wear(outfit)
      .then((isDone) => {
        if (!isDone) return; // 그사이 다른 옷을 골랐으면 알리지 않는다
        setIsDressed(true);
        latest.current.onOutfitReady(outfit);
      })
      .catch(() => latest.current.onOutfitError());
  }, [stage, outfit]);

  useEffect(() => {
    stage.setFitMarks(fitMarks, (lines) => latest.current.onFitLines(lines));
  }, [stage, fitMarks]);

  return (
    <div data-dog-room className="relative size-full"> {/* 창 밖으로 넘어가지 않게 여기까지만 그린다 */}
      <div ref={box} role="img" aria-label={label} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {!isDressed && <LoadingNote className="transition-opacity delay-300 duration-200 starting:opacity-0">{loadingMessage}</LoadingNote>}
    </div>
  );
}
