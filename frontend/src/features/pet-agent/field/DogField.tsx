"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";

/**
 * 뛰어다니기: 화면 가득 푸른 들판을 펼치고, 나와 있던 강아지를 데려와 누른 곳으로 달리게 한다. 강아지 옆에 놓인 공은 던지고 터그 줄은 당기며 논다.
 * 이 컴포넌트가 있는 동안 상품과 대화 칸을 반투명하게 하고 누르지 못하게 하는 일은 부르는 쪽이 한다.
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
    home.enterField(box.current!, { toys: true }).then(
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
    const leaveOnEscape = (event: KeyboardEvent) => event.key === "Escape" && setStep("leaving");
    window.addEventListener("keydown", leaveOnEscape);
    return () => window.removeEventListener("keydown", leaveOnEscape);
  }, []);

  const fade = `transition-opacity duration-500 ${step === "open" ? "opacity-100" : "opacity-0"}`;
  return (
    <>
      <div ref={box} role="img" aria-label="푸른 들판에서 뛰어다니는 강아지" className={`fixed inset-0 z-0 touch-none transition-opacity duration-500 ${step === "opening" ? "opacity-0" : ""} ${step === "open" ? "" : "pointer-events-none"} [&_canvas]:size-full`} />
      <div className={`pointer-events-none fixed inset-x-0 top-[92px] z-30 flex flex-col items-center gap-2.5 px-4 ${fade}`}>
        <p className="rounded-full bg-white/75 px-5 py-2.5 text-center text-[14px] font-bold text-foreground backdrop-blur-sm">
          들판을 누르면 그리로 뛰어가요
        </p>
        <button
          ref={back}
          type="button"
          disabled={step !== "open"}
          onClick={() => setStep("leaving")}
          className="shadow-pawfit-sm pointer-events-auto h-11 rounded-full bg-brand px-6 text-[14px] font-bold text-white"
        >
          돌아가기
        </button>
      </div>
    </>
  );
}
