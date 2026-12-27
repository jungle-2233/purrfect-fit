import type { ActiveCondition, ParsedUtteranceResult, ProfileProposal } from "./types";

export function mergeActiveConditions(
  prev: ActiveCondition[],
  incoming: ActiveCondition[],
): ActiveCondition[] {
  const next = [...prev];
  for (const cond of incoming) {
    const existingIndex = next.findIndex(
      (item) =>
        item.kind === cond.kind &&
        (cond.kind === "budget" || cond.kind === "category"),
    );
    if (existingIndex >= 0) {
      next[existingIndex] = cond;
    } else if (!next.some((item) => item.id === cond.id)) {
      next.push(cond);
    }
  }
  return next;
}

/** 예시 대화의 조건은 이 화면에서만 적용한다. 등록 프로필은 읽기 전용이다. */
export function buildProposalsFromChanges(changes: ParsedUtteranceResult["proposedChanges"]): ProfileProposal[] {
  return changes.map((change) => ({
    ...change,
    id: `prop-${change.kind}-${change.value}`,
    status: change.risk === "safety" ? "pending_confirm" : "applied",
  }));
}
