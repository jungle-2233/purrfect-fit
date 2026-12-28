"use client";

import { useEffect, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { DOG_PROFILE_CHANGE, fetchDogProfile, isLoginRequired, removeOldPhotos } from "./api";
import type { DogProfile } from "./types";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; dog: DogProfile | null; needsLogin: boolean };

const LOADING: State = { status: "loading" };
const LOGGED_OUT: State = { status: "ready", dog: null, needsLogin: true };

// 로그아웃한 뒤 새로 뜬 화면도 알아야 해서 화면마다 두지 않고 함께 기억한다.
let wasLoggedIn = false;

/** 로그인한 회원의 강아지. 로그인하지 않았으면 dog는 null이고 needsLogin이 true다. */
export function useDogProfile(): State {
  const userId = useMockSession().session?.userId ?? null;
  const [loaded, setLoaded] = useState<{ userId: string | null; state: State }>({ userId: null, state: LOADING });

  useEffect(removeOldPhotos, []);

  useEffect(() => {
    if (userId !== null) wasLoggedIn = true;
    // 로그아웃 요청이 끝나기 전에 다시 읽으면 앞사람의 강아지가 온다.
    else if (wasLoggedIn) return;

    let ignore = false;
    function load() {
      fetchDogProfile()
        .then((dog): State => ({ status: "ready", dog, needsLogin: false }))
        .catch((error: unknown): State => (isLoginRequired(error) ? LOGGED_OUT : { status: "failed" }))
        .then((state) => {
          if (!ignore) setLoaded({ userId, state });
        });
    }
    load();
    window.addEventListener(DOG_PROFILE_CHANGE, load);
    return () => {
      ignore = true;
      window.removeEventListener(DOG_PROFILE_CHANGE, load);
    };
  }, [userId]);

  if (userId === null && wasLoggedIn) return LOGGED_OUT;
  // loaded.userId가 null이면 로그인 확인이 끝나기 전에 읽은 것이다. 같은 쿠키로 읽었으니 그대로 쓴다.
  if (loaded.userId === null || loaded.userId === userId) return loaded.state;
  return LOADING;
}
