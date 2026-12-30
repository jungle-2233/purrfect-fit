"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";

/**
 * 뛰어다니기: 화면 가득 푸른 들판을 펼치고, 나와 있던 강아지를 데려와 누른 곳으로 달리게 한다.
 * 강아지와 장난감은 강아지가 원래 있던 칸의 자리에 보인다. 대화와 상품 칸은 그 위에 그대로 있어, 들판에서도 말하고 옷을 갈아입힐 수 있다.
 * onStep("open") = 들판이 펼쳐지기 시작할 때, "leaving" = 돌아가기를 눌러 걷히기 시작할 때, "closed" = 강아지가 받침 위로 다 돌아왔을 때
 */
export function DogField({ onStep }: { onStep: (step: "open" | "leaving" | "closed") => void }) {
  const { stage } = useShownStage();
  const [home] = useState(stage); // 들판에 있는 동안 강아지가 새로 만들어지면(다른 stage) 들판을 걷는다
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState<"opening" | "open" | "leaving">("opening");
  const isGone = !home || stage !== home;

  const tell = useRef(onStep);
  useEffect(() => {
    tell.current = onStep;
  });

  useLayoutEffect(() => {
    if (!home) return;
    let stopped = false;
    home.enterField(box.current!).then(
      (isOut) => {
        if (!isOut) return;
        setStep("open");
        tell.current("open");
        back.current?.focus({ preventScroll: true });
      },
      () => !stopped && tell.current("closed"),
    );
    return () => {
      stopped = true;
      home.leaveField();
    };
  }, [home]);

  useEffect(() => {
    if (isGone) tell.current("closed");
  }, [isGone]);

  useEffect(() => {
    if (step !== "leaving") return;
    tell.current("leaving");
    let stopped = false;
    home?.comeBack().then(() => !stopped && tell.current("closed"));
    return () => {
      stopped = true;
    };
  }, [step, home]);

  useEffect(() => {
    // 글을 쓰거나 상품 창을 닫으려고 누른 Esc로는 나가지 않는다
    const leaveOnEscape = (event: KeyboardEvent) => {
      const isElsewhere = event.defaultPrevented || event.target instanceof HTMLInputElement || document.querySelector("dialog[open], [aria-modal=true]");
      if (event.key === "Escape" && !isElsewhere) setStep("leaving");
    };
    window.addEventListener("keydown", leaveOnEscape);
    return () => window.removeEventListener("keydown", leaveOnEscape);
  }, []);

  const fade = `transition-opacity duration-500 ${step === "open" ? "opacity-100" : "opacity-0"}`;
  return (
    <>
      <div ref={box} role="img" aria-label="푸른 들판에서 뛰어다니는 강아지" className={`fixed inset-0 z-0 touch-none transition-opacity duration-500 ${step === "opening" ? "opacity-0" : ""} ${step === "open" ? "" : "pointer-events-none"}`} />
      <div className={`pointer-events-none fixed inset-x-0 top-[84px] z-30 flex flex-col items-center gap-2 px-4 lg:top-[92px] ${fade}`}>
        <button
          ref={back}
          type="button"
          disabled={step !== "open"}
          onClick={() => setStep("leaving")}
          className="shadow-pawfit-sm pointer-events-auto h-11 rounded-full bg-brand px-6 text-[14px] font-bold text-white"
        >
          돌아가기
        </button>
        {/* 처음에만 알려 주고 사라진다 */}
        <p className="rounded-full bg-white px-4 py-2 text-center text-[13px] font-bold break-keep text-foreground opacity-0 [animation:field-hint_9s_ease-out] sm:text-[14px]">
          땅을 누르면 뛰어가고, 공과 줄은 끌어서 놀아요
        </p>
      </div>
    </>
  );
}
