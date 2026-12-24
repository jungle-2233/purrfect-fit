"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type Cm = { neck?: number | null; chest: number; back: number };

type Viewer = {
  show(
    url: string,
    options: { frontAngle?: number; coatUrl?: string; tailUrl?: string; fitUrl?: string },
  ): Promise<boolean>;
  wear(garmentUrl: string, size: string, dogCm: Cm): Promise<string[] | null>;
  takeOff(): void;
  wag(on: boolean): void;
  sway(on: boolean): void;
  dispose(): void;
};

type DogFittingViewerProps = {
  /** 화면 읽기 프로그램이 읽을 설명 */
  label: string;
  bodyUrl: string;
  coatUrl?: string;
  tailUrl?: string;
  fitUrl: string;
  frontAngle?: number;
  /** 불러오는 중이거나 실패했을 때 대신 보여줄 화면 */
  fallback: ReactNode;
  /** 털 살랑거리기 */
  sway?: boolean;
  /** 꼬리 흔들기 */
  wag?: boolean;
  onReadyChange?: (ready: boolean) => void;
  /** 옷 입히기: 세 값이 모두 있을 때만 입힌다. */
  garmentUrl?: string;
  size?: string | null;
  dogCm?: Cm;
  /** "가슴: 4cm 부족" 같은 문장 */
  onGaps?: (lines: string[]) => void;
};

/** 부모 크기를 꽉 채우는 3D 강아지. 배경은 투명하다. */
export function DogFittingViewer({
  label,
  bodyUrl,
  coatUrl,
  tailUrl,
  fitUrl,
  frontAngle = -90,
  fallback,
  sway = false,
  wag = false,
  onReadyChange,
  garmentUrl,
  size = null,
  dogCm,
  onGaps,
}: DogFittingViewerProps) {
  const box = useRef<HTMLDivElement>(null);
  // 어떤 강아지의 결과인지 함께 기억해서, 주소가 바뀌면 저절로 "불러오는 중"이 된다.
  const dogKey = [bodyUrl, coatUrl, tailUrl, fitUrl, frontAngle].join("|");
  const [loaded, setLoaded] = useState<{ dogKey: string; viewer: Viewer } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [garmentError, setGarmentError] = useState("");

  const viewer = loaded?.dogKey === dogKey ? loaded.viewer : null;
  const ready = viewer !== null;
  const failed = failedKey === dogKey;

  const callbacks = useRef({ onReadyChange, onGaps });
  useEffect(() => {
    callbacks.current = { onReadyChange, onGaps };
  }, [onReadyChange, onGaps]);

  // 강아지 불러오기. 사이즈를 바꿀 때는 다시 불러오지 않는다.
  useEffect(() => {
    let stopped = false;
    let made: Viewer | undefined;
    // 3D 도구는 브라우저에서만 돌아가서, 화면이 뜬 뒤에 불러온다.
    import("./dog-viewer")
      .then(async ({ createDogViewer }) => {
        if (stopped || !box.current) return;
        made = createDogViewer(box.current) as Viewer;
        await made.show(bodyUrl, { coatUrl, tailUrl, fitUrl, frontAngle });
        if (stopped) return;
        setFailedKey(null);
        setLoaded({ dogKey, viewer: made });
      })
      .catch(() => {
        if (stopped) return;
        made?.dispose();
        made = undefined;
        setFailedKey(dogKey);
      });
    return () => {
      stopped = true;
      setLoaded(null);
      made?.dispose();
    };
  }, [dogKey, bodyUrl, coatUrl, tailUrl, fitUrl, frontAngle]);

  useEffect(() => {
    callbacks.current.onReadyChange?.(ready);
  }, [ready]);

  const neck = dogCm?.neck;
  const chest = dogCm?.chest;
  const back = dogCm?.back;
  useEffect(() => {
    if (!viewer) return;
    if (!garmentUrl || !size || chest === undefined || back === undefined) {
      viewer.takeOff();
      callbacks.current.onGaps?.([]);
      return;
    }
    let stopped = false;
    viewer
      .wear(garmentUrl, size, { neck, chest, back })
      .then((lines) => {
        if (stopped || !lines) return;
        setGarmentError("");
        callbacks.current.onGaps?.(lines);
      })
      .catch(() => {
        if (!stopped) setGarmentError("옷을 입히지 못했어요. 다시 골라 주세요.");
      });
    return () => {
      stopped = true;
    };
  }, [viewer, garmentUrl, size, neck, chest, back]);

  useEffect(() => {
    viewer?.sway(sway);
  }, [viewer, sway]);
  useEffect(() => {
    viewer?.wag(wag);
  }, [viewer, wag]);

  const message = failed
    ? "3D를 열지 못해 사진으로 보여드려요"
    : ready
      ? garmentUrl && garmentError
      : "3D를 불러오는 중이에요";

  return (
    <div className="relative size-full">
      <div
        ref={box}
        role="img"
        aria-label={label}
        aria-hidden={!ready}
        className={`absolute inset-0 ${ready ? "cursor-grab active:cursor-grabbing" : "invisible"}`}
      />
      {!ready && fallback}
      {message && (
        <p
          role="status"
          className="absolute inset-x-0 bottom-0 text-center text-[12px] font-medium text-foreground-muted"
        >
          {message}
        </p>
      )}
    </div>
  );
}
