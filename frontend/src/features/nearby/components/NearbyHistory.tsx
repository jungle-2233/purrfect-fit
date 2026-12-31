"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { NearbySnapshot } from "../places";

type History = {
  snapshot: NearbySnapshot | null;
  remember: (value: NearbySnapshot) => void;
};

const HistoryContext = createContext<History | null>(null);

// 내 주변 경로를 벗어나면 검색 좌표와 목록 상태도 함께 사라진다.
export function NearbyHistory({ children }: { children: ReactNode }) {
  const [snapshot, remember] = useState<NearbySnapshot | null>(null);
  return <HistoryContext.Provider value={{ snapshot, remember }}>{children}</HistoryContext.Provider>;
}

export function useNearbyHistory() {
  const history = useContext(HistoryContext);
  if (!history) throw new Error("NearbyHistory가 필요합니다.");
  return history;
}
