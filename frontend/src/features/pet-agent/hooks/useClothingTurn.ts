"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { sendClothingTurn } from "../api";
import type { ClothingTurnResponse } from "../types";

type Turn =
  | { status: "sending"; text: string }
  | { status: "answered"; text: string; answer: ClothingTurnResponse }
  | { status: "failed"; text: string; message: string };

export function useClothingTurn(petId: string | null) {
  const [turn, setTurn] = useState<Turn | null>(null);
  const pending = useRef<AbortController | null>(null);
  const previousTurn = useRef<{ petId: string; continuation: string } | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  function clear() {
    pending.current?.abort();
    pending.current = null;
    previousTurn.current = null;
    setTurn(null);
  }

  async function send(text: string) {
    if (!text || pending.current) return;
    if (!petId) {
      setTurn({ status: "failed", text, message: "로그인하고 반려견을 등록하면 맞는 옷을 찾아드려요." });
      return;
    }
    const request = new AbortController();
    const previous = previousTurn.current;
    const continuation = previous?.petId === petId ? previous.continuation : undefined;
    pending.current = request;
    setTurn({ status: "sending", text });
    try {
      const answer = await sendClothingTurn(petId, text, request.signal, continuation);
      if (request.signal.aborted) return;
      if (answer.petId !== petId) throw new Error("반려견이 달라요.");
      previousTurn.current = answer.continuation ? { petId, continuation: answer.continuation } : null;
      setTurn({ status: "answered", text, answer });
    } catch (error) {
      if (request.signal.aborted) return;
      const message = error instanceof ApiError && error.status === 401
        ? "다시 로그인한 뒤 요청해 주세요."
        : "추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
      setTurn({ status: "failed", text, message });
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }

  return { turn, clear, send };
}
