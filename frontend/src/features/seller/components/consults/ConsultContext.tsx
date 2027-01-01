"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { VetConsults } from "../../consultTypes";
import { fetchVetConsults } from "../../consultsApi";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";

/** null은 상담에 답하는 병원이 아닌 계정, undefined는 서버에서 확인하지 못한 상태다. */
type Loaded = VetConsults | null | undefined;

type ConsultState = {
  hospitalName?: string;
  consults: Loaded;
  /** 목록을 불러온 시각. 남은 시간을 여기에 맞춘다. */
  now: number;
  isLoadFailed: boolean;
  reload: () => Promise<void>;
};

const ConsultContext = createContext<ConsultState | null>(null);

export function useConsults(): ConsultState {
  const state = useContext(ConsultContext);
  if (!state) throw new Error("ConsultProvider 안에서만 쓸 수 있어요.");
  return state;
}

type Props = { initialConsults: Loaded; hospitalName?: string; children: ReactNode };

/** 메뉴와 상담 화면이 같은 상담 목록을 본다. */
export function ConsultProvider({ initialConsults, hospitalName, children }: Props) {
  const [state, setState] = useState(() => ({ consults: initialConsults, now: Date.now(), isLoadFailed: false }));
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    const next = await fetchVetConsults().catch(() => undefined);
    if (request !== latest.current) return; // 늦게 온 예전 목록으로 덮지 않는다
    setState((old) => ({
      consults: next === undefined ? old.consults : next,
      now: Date.now(),
      isLoadFailed: next === undefined,
    }));
  }, []);

  useAutoRefresh(Boolean(state.consults), reload);

  return <ConsultContext value={{ ...state, hospitalName, reload }}>{children}</ConsultContext>;
}
