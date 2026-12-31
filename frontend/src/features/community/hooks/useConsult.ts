import { useRef, useState } from "react";
import { askAi, askEveryVet, fetchMyConsults, sendConsult } from "../api";
import { topicOf } from "../consultText";
import { CONSULT_PATH } from "../text";
import type { AiReply, Consult, ConsultTopic } from "../types";
import { useSubmit } from "./useSubmit";

/** 수의사에게 보내기 전까지의 상담 하나. lines는 보호자가 차례로 적은 말이다. */
export function useConsult(onSent: (consults: Consult[], consultId: string, isShown: boolean) => void) {
  const [topic, setTopic] = useState<ConsultTopic | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [reply, setReply] = useState<AiReply | null>(null);
  const asking = useSubmit();
  const sending = useSubmit();
  const latest = useRef(0);

  function reset() {
    latest.current += 1; // 그만둔 질문의 답이 늦게 와도 쓰지 않는다
    setTopic(null);
    setLines([]);
    setReply(null);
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
    topic, lines, reply, reset,
    isAsking: asking.isSaving, askError: asking.error,
    isSending: sending.isSaving, sendError: sending.error,
    /** 앞에 적은 말과 상관없이 새로 묻는다. */
    start: (question: string, next = topicOf(question)) => ask(next, [question]),
    /** 앞에 적은 말에 증상을 더해 묻는다. */
    tell: (text: string) => ask(topicOf(text) ?? topic, [...lines, text]),
    retry: () => ask(topic, lines),
    /** vetId가 null이면 단골이 없는 것이라 바로 공용 목록에 올린다. */
    send: (vetId: string | null, toEveryone: boolean) =>
      sending.submit(async () => {
        if (!reply) return;
        const request = latest.current;
        const consultId = await sendConsult(lines.join("\n"), reply, vetId);
        const items = toEveryone ? await askEveryVet(consultId) : await fetchMyConsults();
        const isCurrent = request === latest.current;
        // 보내는 동안 홈이나 다른 화면으로 나갔으면 상담 화면으로 다시 데려오지 않는다
        const isShown = isCurrent && location.pathname + location.search === CONSULT_PATH;
        if (isCurrent && !isShown) reset(); // 앞으로 가기로 돌아와도 같은 상담을 또 보내지 않게 비운다
        onSent(items, consultId, isShown);
      }, "보내지 못했어요. 잠시 뒤에 다시 눌러 주세요."),
  };
}
