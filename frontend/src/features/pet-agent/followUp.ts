export type FollowUp = {
  changeId: string;
  kind: "weight_loss" | "weight_gain";
  saidOn: string;
  days: number;
};

export function exampleFollowUp(mode: string | null): FollowUp | null {
  if (mode !== "loss" && mode !== "gain") return null;
  return {
    changeId: "preview-" + mode,
    kind: mode === "loss" ? "weight_loss" : "weight_gain",
    saidOn: "2026-12-15",
    days: 14,
  };
}

export function followUpText({ kind, days }: FollowUp) {
  const change = kind === "weight_loss" ? "살 빠졌다고" : "살쪘다고";
  const elapsed = days % 7 === 0 ? days / 7 + "주" : days + "일";
  return change + " 한 지 " + elapsed + " 됐어요. 몸무게를 다시 재 볼까요?";
}

export function dismissalKey(petId: string, changeId: string) {
  return "pawfit-follow-up:" + petId + ":" + changeId;
}

export function wasPostponed(key: string, today: string) {
  try {
    return localStorage.getItem(key) === today;
  } catch {
    return false;
  }
}

export function postpone(key: string, today: string) {
  try {
    localStorage.setItem(key, today);
  } catch {
    // 저장이 제한되면 현재 화면에서만 숨긴다.
  }
}
