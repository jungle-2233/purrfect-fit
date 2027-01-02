import { isQuoteLinkQuery } from "@/lib/quotePrefill";

export interface ReplyItem {
  name: string;
  note: string;
}

// 백엔드 answer_validation.py의 ReplyItem이 만드는 줄. 이 형식이 아닌 글은 모두 그대로 보여 준다.
const ITEM_LINE = /^(비교|제외)\s*\|\s*(.+?)\s*\|\s*(.+)$/;

// 서버가 업체 조회 결과에 붙이는 견적 링크만 채팅에서 클릭할 수 있게 한다.
const QUOTE_LINK_LINE = /^\[견적 확인\]\((\/nearby\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/quote(?:\?([\w%&=+.:\-]+))?)\)$/i;

export function replyQuoteHref(line: string) {
  const match = QUOTE_LINK_LINE.exec(line);
  return match && (!match[2] || isQuoteLinkQuery(match[2])) ? match[1] : undefined;
}

/** 답변을 글과 상품별 항목으로 나누고, 마지막 질문 또는 본문 첫 문장을 강조한다. */
export function splitReply(reply: string) {
  const compared: ReplyItem[] = [];
  const passed: ReplyItem[] = [];
  const paragraphs: string[][] = [];
  for (const line of reply.split("\n").map((text) => text.trim()).filter(Boolean)) {
    const [, kind, name, note] = ITEM_LINE.exec(line) ?? [];
    if (kind) (kind === "비교" ? compared : passed).push({ name, note });
    else paragraphs.push(line.split(/(?<=[.!?])\s+/));
  }
  const sentences = paragraphs.flat();
  const question = sentences.findLastIndex((sentence) => sentence.endsWith("?"));
  // 서버가 최종 답변 앞에 붙인 품목 안내는 유지하되, 안내만 있을 때만 강조한다.
  const hasGuidance = paragraphs.length > 1 && sentences[0].startsWith("먼저 살펴볼 품목: ");
  const firstBodyIndex = hasGuidance ? paragraphs[0].length : 0;
  const keyIndex = question >= 0 ? question : firstBodyIndex;

  let index = 0;
  const text = paragraphs.flatMap((paragraph) => {
    const key = keyIndex - index;
    index += paragraph.length;
    if (key < 0 || key >= paragraph.length) return [{ text: paragraph.join(" "), isKey: false }];
    return [
      { text: paragraph.slice(0, key).join(" "), isKey: false },
      { text: paragraph[key], isKey: true },
      { text: paragraph.slice(key + 1).join(" "), isKey: false },
    ].filter((part) => part.text);
  });
  return { text, compared, passed };
}
