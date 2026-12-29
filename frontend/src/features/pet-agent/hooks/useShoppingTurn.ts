"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { ApiError } from "@/lib/apiClient";
import { nextPanel } from "../recommendationPanel";
import { fetchChatSession, sendShoppingTurn } from "../shoppingApi";
import {
  enterTalk, getTalk, markSending, NO_CONVERSATION, NO_TALK, patchTalk, resetTalk, startRequest, stopTurn, subscribeTalk,
} from "../talkStore";
import { forgetChatSession, readChatSessionId, rememberChatSession } from "../workspaceStorage";

async function readConversation(petId: string, id: string, signal: AbortSignal) {
  const chat = await fetchChatSession(petId, id, signal);
  if (signal.aborted || chat.petId !== petId || chat.sessionId !== id) return;

  const [user, assistant] = chat.messages.slice(-2);
  if (user?.role !== "user" || assistant?.role !== "assistant") return;
  return {
    table: chat.table,
    conversation: { messages: chat.messages, activeConditions: chat.activeConditions ?? [] },
    turn: { status: "restored" as const, text: user.text, reply: assistant.text },
  };
}

async function restore(owner: string, petId: string, signal: AbortSignal) {
  try {
    const saved = readChatSessionId(owner);
    const restored = saved ? await readConversation(petId, saved, signal) : undefined;
    if (!signal.aborted && restored) patchTalk({ ...restored, sessionId: saved });
  } catch (error) {
    if (!signal.aborted && error instanceof ApiError && error.status === 404) forgetChatSession(owner);
  } finally {
    if (!signal.aborted) patchTalk({ isRestoring: false });
  }
}

function openTalk(owner: string, petId: string | null) {
  const leave = enterTalk();
  // 다른 화면을 보는 동안 기다리던 질문이나 새로 온 답이 있으면 그대로 보여 준다
  if (getTalk().owner !== owner || !getTalk().turn) {
    resetTalk({ owner, petId, isRestoring: petId !== null });
    if (petId) void restore(owner, petId, startRequest());
  }
  return leave;
}

function clear() {
  const { owner, petId } = getTalk();
  if (owner) forgetChatSession(owner);
  resetTalk({ owner, petId });
}

/** 대화를 이어갈 수 없을 때 연결을 끊는다. 다음 말은 새 대화로 시작한다. */
function dropSession(owner: string) {
  forgetChatSession(owner);
  patchTalk({ sessionId: undefined, table: undefined, conversation: NO_CONVERSATION });
}

/** 상품 목록만 닫는다. 대화는 그대로 둔다. */
function hideResults() {
  patchTalk({ panel: null });
}

function select(key: string, productId: string | null, name: string) {
  const { selecting, queuedSelections = [] } = getTalk();
  if (selecting) {
    // 같은 세션에 동시에 쓰지 않고, 품목별로 가장 최근에 고른 상품만 남긴다.
    patchTalk({ queuedSelections: [
      ...queuedSelections.filter(item => item.key !== key), { key, productId, name },
    ] });
    return;
  }
  if (getTalk().turn?.status === "sending") stopTurn();
  return send(`${name} 선택${productId ? "" : " 해제"}`, { key, productId });
}

async function send(text: string, selection?: { key: string; productId: string | null },
  preparedSession?: string) {
  const { owner, petId, turn, isRestoring } = getTalk();
  const sessionId = preparedSession ?? getTalk().sessionId;
  if (!text || !owner || isRestoring || turn?.status === "sending") return;
  if (!petId) {
    patchTalk({ turn: { status: "needs_profile", text } });
    return;
  }
  const signal = startRequest();
  const branch = Boolean(getTalk().table?.length && !selection);
  patchTalk({ selecting: Boolean(selection) });
  markSending(text);
  try {
    const answer = await sendShoppingTurn(petId, text, signal, sessionId, selection, branch);
    if (signal.aborted) return;
    if (answer.petId !== petId) throw new Error("반려견이 달라요.");
    rememberChatSession(owner, answer.sessionId);
    patchTalk({
      table: answer.table,
      panel: nextPanel(getTalk().panel, answer),
      sessionId: answer.sessionId,
      conversation: {
        messages: [
          ...(branch || sessionId === answer.sessionId ? getTalk().conversation.messages : []),
          { role: "user", text },
          { role: "assistant", text: answer.reply },
        ],
        activeConditions: answer.activeConditions ?? answer.conditions,
      },
      turn: { status: "answered", text, answer },
    });
  } catch (error) {
    if (signal.aborted) return;
    // 인증·세션이 달라진 뒤에는 이전 상품을 장바구니에 담을 수 없도록 비운다.
    if (error instanceof ApiError && [401, 404, 409].includes(error.status)) patchTalk({ panel: null, table: undefined });
    let unsent: string | undefined;
    let message = "추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
    if (error instanceof ApiError && error.status === 409 && sessionId) {
      // 충돌한 문장을 바뀐 조건으로 자동 재전송하지 않는다.
      const latest = await readConversation(petId, sessionId, signal).catch(() => undefined);
      if (signal.aborted) return;

      if (latest) {
        patchTalk({ table: latest.table, conversation: latest.conversation, turn: { ...latest.turn, unsent: selection ? undefined : text } });
        return;
      }
      dropSession(owner);
      unsent = text;
      message = "바뀐 대화를 불러오지 못했어요. 다음 메시지는 새 대화로 시작해요.";
    } else if (error instanceof ApiError && error.status === 401) {
      message = "다시 로그인한 뒤 요청해 주세요.";
    } else if (error instanceof ApiError && error.status === 404 && sessionId) {
      dropSession(owner);
      message = "이전 대화를 이어갈 수 없어요. 찾을 상품과 조건을 다시 알려 주세요.";
    }
    patchTalk({ turn: { status: "failed", text, message, unsent } });
  } finally {
    if (!signal.aborted && selection) {
      const { turn: saved, queuedSelections = [] } = getTalk();
      const [next, ...remaining] = queuedSelections;
      const canContinue = next && saved?.status === "answered";
      patchTalk({ selecting: false, queuedSelections: canContinue ? remaining : undefined });
      if (canContinue && !signal.aborted) void select(next.key, next.productId, next.name);
    }
  }
}

/** 대화 화면이 쓰는 대화. 화면을 떠나도 보낸 질문의 답은 계속 기다린다. setDraft는 지금 떠 있는 화면의 입력칸이다. */
export function useShoppingTurn(petId: string | null, owner: string | null, setDraft: Dispatch<SetStateAction<string>>) {
  const talk = useSyncExternalStore(subscribeTalk, getTalk, () => NO_TALK);
  // 떠나는 화면과 알림이 한꺼번에 바뀌도록 화면을 그리기 전에 처리한다
  useLayoutEffect(() => (owner ? openTalk(owner, petId) : undefined), [owner, petId]);

  const isMine = owner !== null && talk.owner === owner;
  const { turn, panel, conversation } = isMine ? talk : NO_TALK;
  const unsent = turn?.status === "restored" || turn?.status === "failed" ? turn.unsent : undefined;
  useEffect(() => {
    if (unsent) setDraft((current) => current || unsent); // 새로 쓰던 글이 있으면 덮어쓰지 않는다
  }, [unsent, setDraft]);

  const previousMessages = turn?.status === "answered" || turn?.status === "restored"
    ? conversation.messages.slice(0, -2)
    : conversation.messages;
  return {
    turn,
    select,
    table: isMine ? talk.table : undefined,
    sessionId: isMine ? talk.sessionId : undefined,
    panel,
    hideResults,
    isRestoring: Boolean(petId && owner && (!isMine || talk.isRestoring)),
    previousMessages,
    activeConditions: conversation.activeConditions,
    clear,
    stop: stopTurn,
    send: (text: string, preparedSession?: string) => send(text, undefined, preparedSession),
    viewStock: (id: string) => send("후보 보기", undefined, id),
  };
}
