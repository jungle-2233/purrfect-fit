import { useRef, useState } from "react";
import { askAi, sendConsult } from "../api";
import { topicOf } from "../consultText";
import { CONSULT_PATH } from "../text";
import type { Consult, ConsultQuestion, ConsultTopic } from "../types";
import { useSubmit } from "./useSubmit";

/** 보호자가 한 번 물은 말과 그 답. 답을 기다리거나 못 받았으면 null */
export type Turn = { text: string; reply: Consult | null };

/** 수의사에게 보내기 전까지의 상담 하나. turns는 묻고 답한 차례대로다. */
export function useConsult(petId: string | undefined, onSent: (consults: Consult[], consultId: string, isShown: boolean) => void) {
  const [picked, setPicked] = useState<ConsultTopic | null>(null);
  const [asked, setAsked] = useState<ConsultQuestion | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const asking = useSubmit();
  const sending = useSubmit();
  const latest = useRef(0);
  const reply = turns.at(-1)?.reply ?? null;
  const topic = picked ?? reply?.topic ?? asked?.topic ?? null;

  /** 비우고 새 질문을 기다린다. 주제를 고르면 다음 질문을 그 주제로 묻는다. */
  function reset(topicToAsk: ConsultTopic | null = null) {
    latest.current += 1; // 그만둔 질문의 답이 늦게 와도 쓰지 않는다
    setPicked(topicToAsk);
    setAsked(null);
    setTurns([]);
  }

  /** 서버는 마지막 상담만 남기므로 앞에 한 말까지 이어서 보낸다. 답을 못 받아 다시 물을 때만 앞의 consultId를 그대로 쓴다. */
  async function ask(nextTopic: ConsultTopic | null, text: string, before: Turn[], consultId: string = crypto.randomUUID()) {
    if (!petId) return;
    reset();
    const request = latest.current;
    const question = { consultId, petId, topic: nextTopic, question: [...before.map((turn) => turn.text), text].join("\n") };
    setAsked(question);
    setTurns([...before, { text, reply: null }]);
    await asking.submit(async () => {
      const answer = await askAi(question);
      if (request === latest.current) setTurns([...before, { text, reply: answer }]);
    }, "답을 받지 못했어요.");
  }

  return {
    topic, turns, reply, reset, pick: setPicked,
    isAsking: asking.isSaving, askError: asking.error,
    isSending: sending.isSaving, sendError: sending.error,
    /** 앞에 적은 말과 상관없이 새로 묻는다. 고른 주제와 다른 것을 물으면 물은 말을 따른다. */
    start: (text: string, chosen: ConsultTopic | null) => ask(topicOf(text) ?? chosen, text, []),
    /** 이어서 묻는다. 앞의 주제를 넘기면 다른 것을 물어도 그 안내가 섞여서, 이어진 말인지는 서버가 고른다. */
    tell: (text: string) => ask(topicOf(text) ?? picked, text, turns),
    retry: () => ask(asked?.topic ?? null, turns.at(-1)?.text ?? "", turns.slice(0, -1), asked?.consultId),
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
