"use client";

import { useEffect, useRef, useState } from "react";
import type { OnboardingScreen } from "../types";

const EXIT_DURATION_MS = 190;

export function useScreenTransition(screen: OnboardingScreen) {
  const [displayedScreen, setDisplayedScreen] = useState<OnboardingScreen>(screen);
  const [isExiting, setIsExiting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (screen === displayedScreen) {
      return;
    }

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }

    const startId = requestAnimationFrame(() => {
      setIsExiting(true);
    });

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setDisplayedScreen(screen);
      setIsExiting(false);
    }, EXIT_DURATION_MS);

    return () => {
      cancelAnimationFrame(startId);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [screen, displayedScreen]);

  return { displayedScreen, isExiting };
}
