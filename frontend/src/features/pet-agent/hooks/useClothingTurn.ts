"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { fetchChatSession, sendClothingTurn } from "../api";
import type { ChatMessage, ClothingTurnResponse } from "../types";
import { forgetChatSession, readChatSessionId, rememberChatSession } from "../workspaceStorage";

type AnsweredTurn = { status: "answered"; text: string; answer: ClothingTurnResponse };

type Turn =
  | { status: "needs_profile"; text: string }
  | { status: "sending"; text: string; previous: AnsweredTurn | undefined }
  | AnsweredTurn
  | { status: "restored"; text: string; reply: string }
  | { status: "failed"; text: string; message: string };

export function useClothingTurn(petId: string | null, owner: string | null) {
  const [turn, setTurn] = useState<Turn | null>(null);
  const [conversation, setConversation] = useState<{ messages: ChatMessage[]; activeConditions: string[] }>(
    { messages: [], activeConditions: [] },
  );
  const pending = useRef<AbortController | null>(null);
  const restoring = useRef<AbortController | null>(null);
  const sessionId = useRef<string | undefined>(undefined);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!owner) return;
    const saved = readChatSessionId(owner);
    sessionId.current = saved;
    if (!petId || !saved) return;

    const request = new AbortController();
    restoring.current = request;
    void fetchChatSession(petId, saved, request.signal).then((chat) => {
      if (request.signal.aborted || chat.petId !== petId || chat.sessionId !== saved) return;
      const [user, assistant] = chat.messages.slice(-2);
      if (user?.role === "user" && assistant?.role === "assistant") {
        setConversation({ messages: chat.messages, activeConditions: chat.activeConditions ?? [] });
        setTurn({ status: "restored", text: user.text, reply: assistant.text });
      }
    }).catch((error: unknown) => {
      if (request.signal.aborted) return;
      if (error instanceof ApiError && error.status === 404) {
        sessionId.current = undefined;
        forgetChatSession(owner);
      }
    });
    return () => request.abort();
  }, [owner, petId]);

  function clear() {
    pending.current?.abort();
    pending.current = null;
    restoring.current?.abort();
    sessionId.current = undefined;
    if (owner) forgetChatSession(owner);
    setConversation({ messages: [], activeConditions: [] });
    setTurn(null);
  }

  async function send(text: string) {
    if (!text || pending.current) return;
    if (!petId) {
      setTurn({ status: "needs_profile", text });
      return;
    }
    const request = new AbortController();
    restoring.current?.abort();
    pending.current = request;
    setTurn({ status: "sending", text, previous: turn?.status === "answered" ? turn : undefined });
    try {
      const answer = await sendClothingTurn(petId, text, request.signal, sessionId.current);
      if (request.signal.aborted) return;
      if (answer.petId !== petId) throw new Error("반려견이 달라요.");
      const previousSessionId = sessionId.current;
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
      let message = "추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
      if (error instanceof ApiError && error.status === 401) {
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
  return { turn, previousMessages, activeConditions: conversation.activeConditions, clear, send };
}
