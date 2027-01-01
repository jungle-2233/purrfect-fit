import { ApiError } from "@/lib/apiClient";
import { regularSelections, restoredPanel } from "../recommendationPanel";
import { saveSelections } from "../shoppingApi";
import { getTalk, patchTalk, subscribeTalk } from "../talkStore";
import type { ShoppingTurnResponse } from "../types";
import { rememberChatSession } from "../workspaceStorage";

const delays = [1000, 3000, 8000];
const offline = "인터넷에 연결되면 선택을 저장할게요.";
const failed = "아직 선택을 저장하지 못했어요. 이 탭을 닫으면 선택이 사라질 수 있어요.";
type Picks = Record<string, string[]>;
type Pending = { owner: string; petId: string; sessionId: string; picks: Picks; retries: number };

// talkStore에는 한 대화만 열린다. 저장 중 추가 변경은 마지막 전체 선택으로 합친다.
let pending: Pending | undefined;
let flight: Promise<void> | undefined;
let controller: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

export function selectionNotice(panel: ShoppingTurnResponse | null, previous?: Picks) {
  const current = regularSelections(panel);
  return previous && Object.entries(previous).some(([key, ids]) => key !== "stock" && ids.some(id => !current?.[key]?.includes(id)))
    ? "현재 추천 조건에 맞지 않는 상품은 선택에서 뺐어요." : null;
}

export function forgetPendingSave() {
  clearTimeout(timer);
  pending = undefined;
}

subscribeTalk(() => {
  const { owner, sessionId } = getTalk();
  if (pending && (pending.owner !== owner || pending.sessionId !== sessionId)) {
    controller?.abort();
    flight = undefined;
    forgetPendingSave();
  }
});

export function queueSelectionSave(picks: Picks) {
  const { owner, petId, sessionId } = getTalk();
  if (!owner || !petId || !sessionId) return;
  clearTimeout(timer);
  pending = { owner, petId, sessionId, picks, retries: 0 };
  rememberChatSession(owner, sessionId, picks);
  patchTalk({ saveNotice: null });
  queueMicrotask(flush);
}

function flush() {
  if (!pending || flight || getTalk().turn?.status === "sending") return;
  if (navigator.onLine === false) return patchTalk({ saveNotice: offline });

  const job = pending;
  const request = new AbortController();
  controller = request;
  flight = persist(job, request.signal).finally(() => {
    if (request.signal.aborted) return;
    controller = undefined;
    flight = undefined;
    if (pending && pending !== job) flush();
  });
}

async function persist(job: Pending, signal: AbortSignal) {
  const { owner, petId, sessionId, picks } = job;
  try {
    const saved = await saveSelections(petId, sessionId, picks, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    if (pending !== job) return;
    if (saved.sessionId !== sessionId || saved.petId !== petId || !Array.isArray(saved.table)) {
      throw new Error("선택 저장 응답을 확인하지 못했어요.");
    }

    const { panel, conversation } = getTalk();
    const next = restoredPanel({ ...saved, ...conversation });
    // 상품 판정이 그대로면 상세 조회 캐시와 먹여 보기 상태도 유지한다.
    const result = JSON.stringify(panel?.result) === JSON.stringify(next?.result) ? panel?.result : next?.result;
    rememberChatSession(owner, sessionId);
    forgetPendingSave();
    patchTalk({
      panel: panel && next ? { ...panel, ...saved, result: result ?? null } : null,
      measurements: saved.measurements,
      selectionNotice: selectionNotice(next, picks), saveNotice: null,
    });
  } catch (error) {
    if (pending !== job) return;
    const transient = !(error instanceof ApiError) || error.status >= 500 || [408, 409, 429].includes(error.status);
    if (!transient) {
      forgetPendingSave();
      rememberChatSession(owner, sessionId);
      patchTalk({ panel: null, saveNotice: "선택을 저장하지 못했어요. 대화를 다시 열어 주세요." });
    } else if (navigator.onLine === false) {
      patchTalk({ saveNotice: offline });
    } else if (job.retries < delays.length) {
      timer = setTimeout(flush, delays[job.retries++]);
    } else {
      patchTalk({ saveNotice: failed });
    }
  }
}

// 대화 요청도 현재 선택을 저장하므로 진행 중인 쓰기만 기다리고 재시도는 중단한다.
export function pauseSelectionSave() {
  clearTimeout(timer);
  return flight;
}

export function resumeSelectionSave() {
  if (!pending || flight || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
  clearTimeout(timer);
  pending.retries = 0;
  flush();
}

export function watchSelectionRecovery() {
  if (typeof window === "undefined") return;
  const disconnected = () => {
    if (pending) patchTalk({ saveNotice: offline });
  };
  window.addEventListener("offline", disconnected);
  window.addEventListener("online", resumeSelectionSave);
  window.addEventListener("pageshow", resumeSelectionSave);
  document.addEventListener("visibilitychange", resumeSelectionSave);
  resumeSelectionSave();
  return () => {
    window.removeEventListener("offline", disconnected);
    window.removeEventListener("online", resumeSelectionSave);
    window.removeEventListener("pageshow", resumeSelectionSave);
    document.removeEventListener("visibilitychange", resumeSelectionSave);
  };
}
