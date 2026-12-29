"use client";

import { useEffect, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { DOG_PROFILE_CHANGE, fetchDogProfile, isLoginRequired, removeOldPhotos } from "./api";
import type { DogProfile } from "./types";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; dog: DogProfile | null; needsLogin: boolean };

const LOADING: State = { status: "loading" };
const LOGGED_OUT: State = { status: "ready", dog: null, needsLogin: true };

/** 로그인한 회원의 강아지. 로그인하지 않았으면 dog는 null이고 needsLogin이 true다. */
export function useDogProfile(): State {
  const { session, restoring } = useMockSession();
  const userId = session?.userId ?? null;
  const [loaded, setLoaded] = useState<{ userId: string | null; state: State }>({ userId: null, state: LOADING });

  useEffect(removeOldPhotos, []);

  useEffect(() => {
    // 세션 복구는 useMockSession이 맡는다. 회원이 확인된 뒤에만 조회하고 변경을 구독한다.
    if (userId === null) return;

    let ignore = false;
    let latest = 0;
    function load() {
      const request = ++latest; // 조회가 겹치면 마지막 요청의 응답만 쓴다
      fetchDogProfile()
        .then((dog): State => ({ status: "ready", dog, needsLogin: false }))
        .catch((error: unknown): State => (isLoginRequired(error) ? LOGGED_OUT : { status: "failed" }))
        .then((state) => {
          if (!ignore && request === latest) setLoaded({ userId, state });
        });
    }
    load();
    window.addEventListener(DOG_PROFILE_CHANGE, load);
    return () => {
      ignore = true;
      window.removeEventListener(DOG_PROFILE_CHANGE, load);
    };
  }, [userId]);

  if (userId === null) return restoring ? LOADING : LOGGED_OUT;
  return loaded.userId === userId ? loaded.state : LOADING;
}
