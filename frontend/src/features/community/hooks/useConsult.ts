import { useRef, useState } from "react";
import { askAi, sendConsult } from "../api";
import { topicOf } from "../consultText";
import { CONSULT_PATH } from "../text";
import type { Consult, ConsultQuestion, ConsultTopic } from "../types";
import { useSubmit } from "./useSubmit";

/** 수의사에게 보내기 전까지의 상담 하나. lines는 보호자가 차례로 적은 말이다. */
export function useConsult(petId: string | undefined, onSent: (consults: Consult[], consultId: string, isShown: boolean) => void) {
  const [picked, setPicked] = useState<ConsultTopic | null>(null);
  const [asked, setAsked] = useState<ConsultQuestion | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [reply, setReply] = useState<Consult | null>(null);
  const asking = useSubmit();
  const sending = useSubmit();
  const latest = useRef(0);
  const topic = reply?.topic ?? asked?.topic ?? picked;

  /** 비우고 새 질문을 기다린다. 주제를 고르면 다음 질문을 그 주제로 묻는다. */
  function reset(topicToAsk: ConsultTopic | null = null) {
    latest.current += 1; // 그만둔 질문의 답이 늦게 와도 쓰지 않는다
    setPicked(topicToAsk);
    setAsked(null);
    setLines([]);
    setReply(null);
  }

  /** 답을 못 받아 다시 물을 때만 앞의 consultId를 그대로 쓴다. */
  async function ask(nextTopic: ConsultTopic | null, nextLines: string[], consultId: string = crypto.randomUUID()) {
    if (!petId) return;
    reset();
    const request = latest.current;
    const question = { consultId, petId, topic: nextTopic, question: nextLines.join("\n") };
    setAsked(question);
    setLines(nextLines);
    await asking.submit(async () => {
      const answer = await askAi(question);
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
    retry: () => ask(topic, lines, asked?.consultId),
    send: (toEveryone: boolean) =>
      sending.submit(async () => {
        if (!asked || !reply) return;
        const request = latest.current;
        const consults = await sendConsult(asked, toEveryone);
        const isCurrent = request === latest.current;
        // 보내는 동안 홈이나 다른 화면으로 나갔으면 상담 화면으로 다시 데려오지 않는다
        const isShown = isCurrent && location.pathname + location.search === CONSULT_PATH;
        if (isCurrent && !isShown) reset(); // 앞으로 가기로 돌아와도 같은 상담을 또 보내지 않게 비운다
        onSent(consults, asked.consultId, isShown);
      }, "보내지 못했어요. 잠시 뒤에 다시 눌러 주세요."),
  };
}
