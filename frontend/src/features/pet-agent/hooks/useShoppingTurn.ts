"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { fetchChatSession, sendShoppingTurn } from "../shoppingApi";
import { nextPanel } from "../recommendationPanel";
import type { ChatMessage, ShoppingTurnResponse } from "../types";
import { forgetChatSession, readChatSessionId, rememberChatSession } from "../workspaceStorage";

type AnsweredTurn = { status: "answered"; text: string; answer: ShoppingTurnResponse };

type Turn =
  | { status: "needs_profile"; text: string }
  | { status: "sending"; text: string }
  | AnsweredTurn
  | { status: "restored"; text: string; reply: string; conflict?: boolean }
  | { status: "failed"; text: string; message: string };

async function readConversation(petId: string, id: string, signal: AbortSignal) {
  const chat = await fetchChatSession(petId, id, signal);
  if (signal.aborted || chat.petId !== petId || chat.sessionId !== id) return;

  const [user, assistant] = chat.messages.slice(-2);
  if (user?.role !== "user" || assistant?.role !== "assistant") return;
  return {
    conversation: { messages: chat.messages, activeConditions: chat.activeConditions ?? [] },
    turn: { status: "restored" as const, text: user.text, reply: assistant.text },
  };
}

export function useShoppingTurn(petId: string | null, owner: string | null) {
  const [turn, setTurn] = useState<Turn | null>(null);
  const [panel, setPanel] = useState<ShoppingTurnResponse | null>(null);
  const [conversation, setConversation] = useState<{ messages: ChatMessage[]; activeConditions: string[] }>(
    { messages: [], activeConditions: [] },
  );
  const pending = useRef<AbortController | null>(null);
  const turnBefore = useRef<Turn | null>(null); // 보내기 전 화면. 멈추면 여기로 돌아간다
  const restoring = useRef<AbortController | null>(null);
  const [restoredOwner, setRestoredOwner] = useState<string | null>(null);
  const isRestoring = Boolean(petId && owner && restoredOwner !== owner);
  const sessionId = useRef<string | undefined>(undefined);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!owner || !petId) return;

    const request = new AbortController();
    restoring.current = request;
    async function restoreConversation(petId: string, owner: string) {
      const saved = readChatSessionId(owner);
      if (!saved) return;
      const restored = await readConversation(petId, saved, request.signal);
      if (request.signal.aborted || !restored) return;

      sessionId.current = saved;
      setConversation(restored.conversation);
      setTurn(restored.turn);
    }

    void restoreConversation(petId, owner).catch((error: unknown) => {
      if (request.signal.aborted) return;
      if (error instanceof ApiError && error.status === 404) {
        sessionId.current = undefined;
        forgetChatSession(owner);
      }
    }).finally(() => {
      if (!request.signal.aborted) setRestoredOwner(owner);
    });
    return () => request.abort();
  }, [owner, petId]);

  function clear() {
    pending.current?.abort();
    pending.current = null;
    restoring.current?.abort();
    setRestoredOwner(owner);
    sessionId.current = undefined;
    if (owner) forgetChatSession(owner);
    setConversation({ messages: [], activeConditions: [] });
    setTurn(null);
    setPanel(null);
  }

  /** 답을 그만 기다리고 보내기 전으로 돌아간다. 이미 보낸 요청은 서버에서 끝까지 처리될 수 있다. */
  function stop() {
    pending.current?.abort();
    pending.current = null;
    setTurn(turnBefore.current);
  }

  async function send(text: string, restoreDraft: (draft: string) => void) {
    if (!text || pending.current || isRestoring) return;
    if (!petId) {
      setTurn({ status: "needs_profile", text });
      return;
    }
    const request = new AbortController();
    restoring.current?.abort();
    pending.current = request;
    turnBefore.current = turn;
    setTurn({ status: "sending", text });
    try {
      const answer = await sendShoppingTurn(petId, text, request.signal, sessionId.current);
      if (request.signal.aborted) return;
      if (answer.petId !== petId) throw new Error("반려견이 달라요.");
      const previousSessionId = sessionId.current;
      setPanel(previous => nextPanel(previous, answer));
      sessionId.current = answer.sessionId;
      if (owner) rememberChatSession(owner, answer.sessionId);
      setConversation(previous => ({
        messages: [
          ...(previousSessionId === answer.sessionId ? previous.messages : []),
          { role: "user", text },
          { role: "assistant", text: answer.reply },
        ],
        activeConditions: answer.activeConditions ?? answer.conditions,
      }));
      setTurn({ status: "answered", text, answer });
    } catch (error) {
      if (request.signal.aborted) return;
      // 인증·세션이 달라진 뒤에는 이전 상품을 장바구니에 담을 수 없도록 비운다.
      if (error instanceof ApiError && [401, 404, 409].includes(error.status)) setPanel(null);
      let message = "추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
      if (error instanceof ApiError && error.status === 409 && sessionId.current) {
        // 충돌한 문장을 바뀐 조건으로 자동 재전송하지 않는다.
        const latest = await readConversation(petId, sessionId.current, request.signal)
          .catch(() => undefined);
        if (request.signal.aborted) return;

        restoreDraft(text);
        if (latest) {
          setConversation(latest.conversation);
          setTurn({ ...latest.turn, conflict: true });
          return;
        }

        sessionId.current = undefined;
        if (owner) forgetChatSession(owner);
        setConversation({ messages: [], activeConditions: [] });
        message = "바뀐 대화를 불러오지 못했어요. 다음 메시지는 새 대화로 시작해요.";
      } else if (error instanceof ApiError && error.status === 401) {
        message = "다시 로그인한 뒤 요청해 주세요.";
      } else if (error instanceof ApiError && error.status === 404 && sessionId.current) {
        sessionId.current = undefined;
        if (owner) forgetChatSession(owner);
        setConversation({ messages: [], activeConditions: [] });
        message = "이전 대화를 이어갈 수 없어요. 찾을 상품과 조건을 다시 알려 주세요.";
      }
      setTurn({ status: "failed", text, message });
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }

  const previousMessages = turn?.status === "answered" || turn?.status === "restored"
    ? conversation.messages.slice(0, -2)
    : conversation.messages;
  return { turn, panel, hideResults: () => setPanel(null), isRestoring, previousMessages,
    activeConditions: conversation.activeConditions, clear, stop, send };
}
