import { nextAction } from "./recommendationPanel";
import { splitReply } from "./replyText";
import type { Turn } from "./talkStore";

export function replyOf(turn: Exclude<Turn, { status: "sending" }>): string {
  switch (turn.status) {
    case "answered": return turn.answer.reply;
    case "restored": return turn.reply;
    case "failed": return turn.message;
    case "needs_profile": return "우리 아이에게 맞는 상품을 찾으려면 먼저 아이 정보가 필요해요.";
  }
}

/** 휴대폰의 강아지 옆 말풍선에 넣을 한 문장 */
export function bubbleText(turn: Turn): string {
  if (turn.status === "sending") return "고르고 있어요, 멍!";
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

/** 상품 칸에 보여 줄 상품이 없을 때의 안내 */
export function emptyText(turn: Turn): string {
  if (turn.status === "answered" && turn.answer.result) {
    return nextAction(turn.answer) ?? "조건에 맞는 상품이 없어요.";
  }
  return "찾은 상품이 여기에 모여요.";
}
