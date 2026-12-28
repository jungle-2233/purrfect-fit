import type { ClothingTurnResponse } from "./types";
import type { Turn } from "./talkStore";

export interface TalkNoticeText {
  kind: "sending" | "found" | "reply" | "failed";
  label: string;
  /** 누르면 할 일 */
  action: string;
}

/** 답변에서 바로 보여 줄 상품. 확인이 필요하거나 제외한 옷은 넣지 않는다. */
export function foundItems({ result, catalogMatches }: Pick<ClothingTurnResponse, "result" | "catalogMatches">) {
  return result ? result.recommended : catalogMatches?.items ?? [];
}

/** 다른 화면을 보는 동안 대화가 어떻게 됐는지 한 줄로 알린다. 알릴 것이 없으면 null. */
export function talkNotice(turn: Turn | null): TalkNoticeText | null {
  if (turn?.status === "sending") return { kind: "sending", label: "고르고 있어요, 멍!", action: "자세히" };
  if (turn?.status === "failed") return { kind: "failed", label: "이번엔 못 골랐어요", action: "이유 보기" };
  if (turn?.status !== "answered") return null;

  const { answer } = turn;
  const count = foundItems(answer).length;
  if (count) return { kind: "found", label: "다 골랐어요, 멍!", action: `${count}개 보기` };
  // 되묻는 말과 도와줄 수 없다는 안내가 같은 상태로 온다. 둘 다에 맞는 말을 쓴다.
  if (answer.status === "clarification") return { kind: "reply", label: "할 말이 있어요, 멍!", action: "답하기" };
  if (answer.result?.needsCheck.length) return { kind: "reply", label: "확인할 옷이 있어요, 멍!", action: "보기" };
  return { kind: "failed", label: "이번엔 못 골랐어요", action: "이유 보기" };
}
