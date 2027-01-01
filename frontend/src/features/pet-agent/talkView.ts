import { splitReply } from "./replyText";
import type { Turn } from "./talkStore";
import type { ShoppingTurnResponse } from "./types";

export function replyOf(turn: Exclude<Turn, { status: "sending" }>): string {
  switch (turn.status) {
    case "answered": return turn.answer.reply;
    case "restored": return turn.reply;
    case "failed": return turn.message;
    case "needs_profile": return "우리 아이에게 맞는 상품을 찾으려면 먼저 아이 정보가 필요해요.";
  }
}

/** 지금 답변이 교체 이야기일 때만, 답변 대신 보여 줄 승인 결과와 이전 제안이 끝났는지 */
export function replacementState(turn: Turn, panel: ShoppingTurnResponse | null, approvalNotice?: string) {
  const offer = turn.status === "answered" ? turn.answer.replacement : null;
  const isRestored = turn.status === "restored";
  return {
    approved: isRestored || offer?.approved ? approvalNotice : undefined,
    isOfferGone: Boolean(panel?.replacementUnavailable && (isRestored || (offer && !offer.approved))),
  };
}

/** 휴대폰의 강아지 옆 말풍선에 넣을 한 문장 */
export function bubbleText(turn: Turn, { approved, isOfferGone }: Partial<ReturnType<typeof replacementState>> = {}): string {
  if (turn.status === "sending") return turn.guidance ?? "고르고 있어요, 멍!";
  if (approved) return approved;
  if (isOfferGone) return "이전 제안은 승인할 수 없어요.";
  const reply = replyOf(turn);
  return splitReply(reply).text.find(({ isKey }) => isKey)?.text ?? reply;
}

/** 휴대폰에서 상품 대신 대화를 먼저 펼칠지. 보여 줄 상품이 없거나, 대화에서 눌러야 할 버튼이 있을 때다. */
export function opensTalk(turn: Turn, hasPanel: boolean): boolean {
  if (!hasPanel) return true;
  switch (turn.status) {
    case "sending": return false;
    case "answered": return turn.answer.status === "clarification" && !!turn.answer.quickReplies?.length;
    case "restored": return !!turn.unsent;
    default: return true;
  }
}
