export interface ReplyItem {
  name: string;
  note: string;
}

// 백엔드 answer_validation.py의 ReplyItem이 만드는 줄. 이 형식이 아닌 글은 모두 그대로 보여 준다.
const ITEM_LINE = /^(비교|제외)\s*\|\s*(.+?)\s*\|\s*(.+)$/;

/** 답변을 글과 상품별 항목으로 나누고, 글에서 굵게 보여 줄 한 문장을 고른다. 질문이 있으면 마지막 질문, 없으면 첫 문장이다. */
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
  const keyIndex = Math.max(question, 0);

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
