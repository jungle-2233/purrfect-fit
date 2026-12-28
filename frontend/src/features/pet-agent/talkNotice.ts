import type { Turn } from "./talkStore";

export interface TalkNoticeText {
  kind: "sending" | "found" | "reply" | "failed";
  label: string;
  /** 누르면 할 일 */
  action: string;
}

/** 다른 화면을 보는 동안 대화가 어떻게 됐는지 한 줄로 알린다. 알릴 것이 없으면 null. */
export function talkNotice(turn: Turn | null): TalkNoticeText | null {
  if (turn?.status === "sending") return { kind: "sending", label: "고르고 있어요, 멍!", action: "자세히" };
  // 저장이 충돌하면 지난 대화를 불러온 상태에 보내지 못한 질문이 남는다
  if (turn?.status === "failed" || (turn?.status === "restored" && turn.unsent)) return { kind: "failed", label: "이번엔 못 골랐어요", action: "이유 보기" };
  if (turn?.status !== "answered") return null;

  // 확인이 필요하거나 제외한 상품은 개수에 넣지 않는다.
  const { result } = turn.answer;
  const count = result?.recommended.length;
  if (count) return { kind: "found", label: "다 골랐어요, 멍!", action: `${count}개 보기` };
  // 되묻는 말과 도와줄 수 없다는 안내가 같은 상태로 온다. 둘 다에 맞는 말을 쓴다.
  if (!result) return { kind: "reply", label: "할 말이 있어요, 멍!", action: "답하기" };
  if (result.needsCheck.length) return { kind: "reply", label: "확인할 상품이 있어요, 멍!", action: "보기" };
  return { kind: "failed", label: "이번엔 못 골랐어요", action: "이유 보기" };
}
