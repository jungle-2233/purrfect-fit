"use client";

import { useEffect, useRef, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { useMyDog } from "../my-dog/useMyDog";
import { dogLength, pathTo, readWaited, saveWaited, stopWaiting, WAIT_SECONDS } from "./waiting";

const DOG_URL = "/dogs/curly-white/";
const HIDDEN = { transform: "translateX(-200vw)" }; // 뛰기 시작하면 run-by.js가 옮긴다

/**
 * 강아지 화면에 오래 들르지 않으면 우리 강아지가 뛰어나와 "물어보기" 버튼(data-ask-pet)으로 쏙 들어간다.
 * 상품을 누르는 데 방해되지 않게 클릭은 받지 않고, "애니메이션 줄이기"를 켠 사람에게는 나오지 않는다.
 */
export function MissYou() {
  const still = usePrefersReducedMotion();
  const [isTime, setIsTime] = useState(false);

  useEffect(() => {
    if (still) return;
    const timer = setInterval(() => {
      const waited = readWaited(sessionStorage);
      if (waited === null) return clearInterval(timer);
      if (document.hidden) return;
      saveWaited(waited + 1, sessionStorage);
      // 글을 쓰는 중에는 기다렸다가 나온다
      const isTyping = document.activeElement?.matches("input, textarea, select");
      if (waited + 1 >= WAIT_SECONDS && !isTyping) {
        clearInterval(timer);
        setIsTime(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [still]);

  return isTime && !still ? <RunningDog onDone={() => setIsTime(false)} /> : null;
}

function RunningDog({ onDone }: { onDone: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLParagraphElement>(null);
  const profile = useDogProfile();
  const { isLoading, isMakingCustom, failure, baseUrl, look } = useMyDog(DOG_URL);
  const isReady = profile.status !== "loading" && !isLoading;
  const dog = profile.status === "ready" ? profile.dog : null;
  const finish = useRef(onDone);
  const wearer = useRef({ dog, look });
  useEffect(() => {
    finish.current = onDone;
    wearer.current = { dog, look };
  });

  useEffect(() => {
    if (!isReady || isMakingCustom || failure) return; // 다른 강아지가 나오지 않게, 만드는 중이면 다 될 때까지 기다리고 만들지 못했으면 나오지 않는다
    const stop = new AbortController();
    void (async () => {
      const { createRunBy } = await import("@/components/dog-3d/animated/run-by");
      const button = document.querySelector<HTMLElement>("[data-ask-pet]");
      if (stop.signal.aborted || !host.current || !button) return;
      const length = dogLength(window.innerWidth);
      const { dog: mine, look: mineLook } = wearer.current;
      const size = { neckCm: mine?.neckCm ?? null, chestCm: mine?.chestCm ?? null, backCm: mine?.backCm ?? null, weightKg: mine?.weightKg ?? null };
      const runner = await createRunBy(host.current, { baseUrl, size, look: mineLook, length, signal: stop.signal });
      if (!runner) return;
      stopWaiting(sessionStorage);
      const { left, top, width, height } = button.getBoundingClientRect();
      await runner.run(pathTo([left + width / 2, top + height / 2], length, window.innerWidth, window.innerHeight), {
        onMove({ along, leap }) {
          if (!bubble.current) return;
          const shown = Math.min(1, Math.max(0, (along - 0.1) * 14)) * (1 - Math.min(1, leap * 2.2));
          bubble.current.style.opacity = String(Math.min(1, shown * 1.5));
          bubble.current.style.transform = `translate(-50%, -100%) scale(${0.6 + 0.4 * shown})`;
        },
        onEnter() {
          button.animate(
            [{ scale: "1" }, { scale: "1.08 0.86", offset: 0.2 }, { scale: "0.95 1.1", offset: 0.45 }, { scale: "1.03 0.97", offset: 0.72 }, { scale: "1" }],
            { duration: 560, easing: "ease-out" },
          );
        },
      });
      runner.dispose();
      if (!stop.signal.aborted) finish.current();
    })().catch(() => {
      if (!stop.signal.aborted) finish.current(); // 3D를 못 열면 조용히 넘어간다
    });
    return () => stop.abort();
  }, [isReady, isMakingCustom, failure, baseUrl]);

  return (
    <div ref={host} aria-hidden className="pointer-events-none fixed left-0 top-0 z-40" style={HIDDEN}>
      <p
        ref={bubble}
        className="absolute left-[66%] top-[36%] z-10 whitespace-nowrap rounded-[18px] bg-white px-4 py-2 text-[15px] font-bold text-brand opacity-0 shadow-[0_6px_18px_rgba(40,22,15,0.2)] after:absolute after:left-1/2 after:top-full after:-ml-[7px] after:border-x-[7px] after:border-t-[9px] after:border-x-transparent after:border-t-white"
      >
        보고싶어요!
      </p>
    </div>
  );
}
