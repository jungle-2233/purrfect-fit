import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/apiClient";
import { toDateString } from "@/lib/date";
import { dismissalKey, exampleFollowUp, followUpText, postpone, wasPostponed, type FollowUp } from "../followUp";

async function loadFollowUp(petId: string | null | undefined, signal: AbortSignal) {
  if (process.env.NODE_ENV === "development") {
    const example = exampleFollowUp(new URLSearchParams(window.location.search).get("followUp"));
    if (example) return example;
  }
  if (!petId) return null;
  return apiRequest<FollowUp | null>(`/api/pets/${encodeURIComponent(petId)}/follow-up`, {
    signal, cache: "no-store", skipRefresh: true,
  });
}

export function useWeightFollowUp(petId?: string | null) {
  const [prompt, setPrompt] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void loadFollowUp(petId, signal).then(result => {
      if (signal.aborted || !result) return;
      const key = dismissalKey(petId ?? "preview", result.changeId);
      if (!wasPostponed(key, toDateString(new Date()))) {
        setPrompt({ key, text: followUpText(result) });
      }
    }).catch(() => {
      // 질문 조회에 실패해도 기존 첫 화면은 그대로 둔다.
    });
    return () => controller.abort();
  }, [petId]);

  if (!prompt) return null;
  return {
    text: prompt.text,
    later() {
      postpone(prompt.key, toDateString(new Date()));
      setPrompt(null);
    },
  };
}
