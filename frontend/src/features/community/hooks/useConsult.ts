import { useRef, useState } from "react";
import { askAi, askEveryVet, fetchMyConsults, sendConsult } from "../api";
import { topicOf } from "../consultText";
import type { AiReply, Consult, ConsultTopic } from "../types";
import { useSubmit } from "./useSubmit";

/** 홈 양옆에서 이어지는 상담 하나. lines는 보호자가 차례로 적은 말이고, sent는 수의사에게 보낸 상담이다. */
export function useConsult(onSent: (consults: Consult[]) => void) {
  const [topic, setTopic] = useState<ConsultTopic | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [reply, setReply] = useState<AiReply | null>(null);
  const [sent, setSent] = useState<Consult | null>(null);
  const asking = useSubmit();
  const sending = useSubmit();
  const latest = useRef(0);

  function reset() {
    latest.current += 1; // 그만둔 질문의 답이 늦게 와도 쓰지 않는다
    setTopic(null);
    setLines([]);
    setReply(null);
    setSent(null);
  }

  function ask(nextTopic: ConsultTopic | null, nextLines: string[]) {
    reset();
    const request = latest.current;
    setTopic(nextTopic);
    setLines(nextLines);
    return asking.submit(async () => {
      const answer = await askAi(nextTopic, nextLines.join("\n"));
      if (request === latest.current) setReply(answer);
    }, "답을 받지 못했어요.");
  }

  return {
    topic, lines, reply, sent, reset,
    isAsking: asking.isSaving, askError: asking.error,
    isSending: sending.isSaving, sendError: sending.error,
    /** 주제를 고르면 새로 묻는다. */
    pickTopic: (next: ConsultTopic, question: string) => ask(next, [question]),
    /** 답을 본 뒤에 적으면 증상을 더하고, 이미 보냈으면 새로 묻는다. */
    tell: (text: string) => {
      const before = sent ? [] : lines;
      return ask(topicOf(text) ?? (before.length > 0 ? topic : null), [...before, text]);
    },
    retry: () => ask(topic, lines),
    /** vetId가 null이면 단골이 없는 것이라 바로 공용 목록에 올린다. */
    send: (vetId: string | null, toEveryone: boolean) =>
      sending.submit(async () => {
        if (!reply) return;
        const request = latest.current;
        const consultId = await sendConsult(lines.join("\n"), reply, vetId);
        const consults = toEveryone ? await askEveryVet(consultId) : await fetchMyConsults();
        onSent(consults);
        if (request === latest.current) setSent(consults.find((consult) => consult.consultId === consultId) ?? null);
      }, "보내지 못했어요. 잠시 뒤에 다시 눌러 주세요."),
  };
}
