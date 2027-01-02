"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { ApiError } from "@/lib/apiClient";
import { nextPanel, regularSelections, restoredPanel } from "../recommendationPanel";
import { fetchChatSession, prepareStock, sendShoppingTurn, type PlaceSearchLocation } from "../shoppingApi";
import type { SoldOutCartOption } from "../cartStock";
import type { ReplacementConfirmation, RowPick, ShoppingTurnResponse, TableSelection, WornPreview } from "../types";
import {
  enterTalk, getTalk, markSending, NO_CONVERSATION, NO_TALK, patchTalk, resetTalk, showTurnProgress, startRequest, stopTurn, subscribeTalk,
} from "../talkStore";
import { forgetChatSession, readChatSessionId, readSelections, rememberChatSession } from "../workspaceStorage";
import {
  forgetPendingSave, pauseSelectionSave, queueSelectionSave, resumeSelectionSave, selectionNotice, watchSelectionRecovery,
} from "./selectionSave";

function select({ key, productId, isPicked }: RowPick) {
  const { panel, owner, sessionId, turn } = getTalk();
  if (!owner || !sessionId || !panel?.table || turn?.status === "sending") return;
  if (key === "stock") return send(isPicked ? "상품 선택" : "선택 해제", { key, productId: isPicked ? productId : null });

  const row = panel.table.find(item => item.key === key);
  if (!row || (isPicked && !row.cards.some(c => c.productId === productId && c.bucket === "recommended"))) return;

  const others = row.selectedIds.filter(id => id !== productId);
  const table = panel.table.map(item => item === row ? { ...item, selectedIds: isPicked ? [...others, productId] : others } : item);
  const next = { ...panel, table };
  patchTalk({ panel: next, selectionNotice: null });
  queueSelectionSave(regularSelections(next) ?? {});
}

async function readConversation(owner: string, petId: string, id: string, signal: AbortSignal) {
  const chat = await fetchChatSession(petId, id, signal);
  if (signal.aborted || chat.petId !== petId || chat.sessionId !== id) return;

  const [user, assistant] = chat.messages.slice(-2);
  if (user?.role !== "user" || assistant?.role !== "assistant") return;
  const selections = readSelections(owner, id);
  const panel = restoredPanel(chat, selections);
  if (selections) rememberChatSession(owner, id, regularSelections(panel) ?? {});
  return {
    panel, selectionNotice: selectionNotice(panel, selections),
    measurements: chat.measurements,
    conversation: { messages: chat.messages, activeConditions: chat.activeConditions ?? [] },
    turn: { status: "restored" as const, text: user.text, reply: assistant.text },
  };
}

async function restore(owner: string, petId: string, signal: AbortSignal) {
  try {
    const saved = readChatSessionId(owner);
    const restored = saved ? await readConversation(owner, petId, saved, signal) : undefined;
    if (!signal.aborted && restored && saved) {
      patchTalk({ ...restored, sessionId: saved });
      const pending = readSelections(owner, saved);
      if (pending) queueSelectionSave(pending);
    }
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
  patchTalk({ sessionId: undefined, measurements: undefined, conversation: NO_CONVERSATION });
}

/** 상품 목록만 닫는다. 대화는 그대로 둔다. */
function hideResults() {
  patchTalk({ panel: null });
}

async function openStock(original: SoldOutCartOption) {
  const { owner, petId, isRestoring, turn } = getTalk();
  if (!petId || !owner || isRestoring || (turn && !(turn.status === "failed" && turn.stock === original))) return;
  const signal = startRequest();
  const text = `${original.label} 대체 상품 찾기`;
  markSending(text);
  try {
    const { sessionId } = await prepareStock(petId, original, signal);
    if (signal.aborted) return;
    rememberChatSession(owner, sessionId);
    patchTalk({ sessionId, turn: { status: "restored", text, reply: "품절 대체 후보를 찾았어요. 지금 보실래요?" } });
  } catch {
    if (!signal.aborted) patchTalk({ turn: { status: "failed", text, stock: original, message: "대체 후보를 준비하지 못했어요. 장바구니를 확인해 주세요." } });
  }
}

async function refreshPanel(checkingReplacement = false) {
  const current = getTalk();
  if (!current.owner || !current.petId || !current.sessionId || current.turn?.status === "sending") return;
  const signal = startRequest();
  try {
    const chat = await fetchChatSession(current.petId, current.sessionId, signal);
    if (signal.aborted || chat.petId !== current.petId || chat.sessionId !== current.sessionId) return;
    // 조회 중 저장이 끝났으면 이전 조회의 선택과 교체 승인 버전을 덮어쓰지 않는다.
    const pending = readSelections(current.owner, current.sessionId);
    if (current.panel !== getTalk().panel && !pending) return;
    const selections = pending ?? regularSelections(getTalk().panel);
    const panel = restoredPanel(chat, selections);
    if (pending) queueSelectionSave(regularSelections(panel) ?? {});
    const changed = chat.messages.length !== current.conversation.messages.length
      || chat.messages.at(-1)?.text !== current.conversation.messages.at(-1)?.text;
    const [user, assistant] = chat.messages.slice(-2);
    patchTalk({
      panel, selectionNotice: selectionNotice(panel, selections),
      measurements: chat.measurements,
      ...(changed && user?.role === "user" && assistant?.role === "assistant" ? {
        conversation: { messages: chat.messages, activeConditions: chat.activeConditions ?? [] },
        turn: { status: "restored", text: user.text, reply: assistant.text },
      } : {}),
    });
  } catch {
    if (!signal.aborted) {
      const { panel } = getTalk();
      patchTalk({ panel: checkingReplacement && panel ? {
        ...panel, replacement: null, replacementUnavailable: false,
      } : null });
      throw new Error("최신 교체 조건을 확인하지 못했어요.");
    }
  }
}

type ApplyApproval = (answer: ShoppingTurnResponse, signal: AbortSignal) => Promise<void>;

async function send(text: string, selection?: TableSelection, apply?: ApplyApproval, preview?: WornPreview, confirmation?: ReplacementConfirmation, location?: PlaceSearchLocation) {
  const { owner, petId, turn, sessionId, isRestoring } = getTalk();
  if (!text || !owner || isRestoring || turn?.status === "sending") return;
  if (!petId) {
    patchTalk({ turn: { status: "needs_profile", text } });
    return;
  }
  const signal = startRequest();
  markSending(text);
  try {
    const saving = pauseSelectionSave();
    if (saving) await saving;
    if (signal.aborted) return;
    const selections = sessionId ? regularSelections(getTalk().panel) ?? readSelections(owner, sessionId) : undefined;
    const answer = await sendShoppingTurn(petId, text, signal, sessionId, selection,
      confirmation ? undefined : (kind) => showTurnProgress(signal, kind), preview, selections, confirmation, location);
    if (signal.aborted) return;
    if (answer.petId !== petId) throw new Error("반려견이 달라요.");
    // 서버가 검증한 선택을 저장했으므로 미전송 선택을 지운다. 새로고침 시 서버에서 복원한다.
    forgetPendingSave();
    rememberChatSession(owner, answer.sessionId);
    if (answer.replacement?.approved && apply && answer.sessionId === sessionId) {
      await apply(answer, signal);
      if (signal.aborted) return;
    }
    const panel = nextPanel(getTalk().panel, answer);
    patchTalk({
      panel,
      saveNotice: null,
      selectionNotice: selectionNotice(panel, selections),
      panelText: answer.result && !selection ? text : getTalk().panelText,
      sessionId: answer.sessionId,
      measurements: answer.measurements,
      conversation: {
        messages: [
          ...(sessionId === answer.sessionId ? getTalk().conversation.messages : []),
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
    if (error instanceof ApiError && [401, 404, 409].includes(error.status)) {
      forgetPendingSave();
      patchTalk({ panel: null, saveNotice: null });
    }
    let unsent: string | undefined;
    let message = "추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
    if (error instanceof ApiError && error.status === 409 && sessionId) {
      // 충돌한 문장을 바뀐 조건으로 자동 재전송하지 않는다.
      const latest = await readConversation(owner, petId, sessionId, signal).catch(() => undefined);
      if (signal.aborted) return;

      if (latest) {
        patchTalk({
          ...latest, turn: { ...latest.turn, unsent: confirmation ? undefined : text },
          ...(confirmation ? { selectionNotice: "교체안이 바뀌었어요. 최신 조건을 다시 확인해 주세요." } : {}),
        });
        const pending = readSelections(owner, sessionId);
        if (pending) queueSelectionSave(pending);
        return;
      }
      dropSession(owner);
      unsent = confirmation ? undefined : text;
      message = "바뀐 대화를 불러오지 못했어요. 다음 메시지는 새 대화로 시작해요.";
    } else if (error instanceof ApiError && error.status === 401) {
      message = "다시 로그인한 뒤 요청해 주세요.";
    } else if (error instanceof ApiError && error.status === 404 && sessionId) {
      dropSession(owner);
      message = "이전 대화를 이어갈 수 없어요. 찾을 상품과 조건을 다시 알려 주세요.";
    } else if (confirmation) {
      const { panel } = getTalk();
      if (panel?.replacement) patchTalk({ panel: { ...panel, replacement: null } });
      message = "승인 결과를 확인하지 못했어요. 교체안을 다시 확인해 주세요.";
    }
    patchTalk({ turn: { status: "failed", text: confirmation ? "" : text, message, unsent } });
  } finally {
    if (!signal.aborted) resumeSelectionSave();
  }
}

/** 대화 화면이 쓰는 대화. 화면을 떠나도 보낸 질문의 답은 계속 기다린다. setDraft는 지금 떠 있는 화면의 입력칸이다. */
export function useShoppingTurn(petId: string | null, owner: string | null, setDraft: Dispatch<SetStateAction<string>>, apply?: ApplyApproval) {
  const talk = useSyncExternalStore(subscribeTalk, getTalk, () => NO_TALK);
  // 떠나는 화면과 알림이 한꺼번에 바뀌도록 화면을 그리기 전에 처리한다
  useLayoutEffect(() => (owner ? openTalk(owner, petId) : undefined), [owner, petId]);
  useEffect(watchSelectionRecovery, []);

  const isMine = owner !== null && talk.owner === owner;
  const { turn, panel, panelText, conversation, sessionId } = isMine ? talk : NO_TALK;
  const unsent = turn?.status === "restored" || turn?.status === "failed" ? turn.unsent : undefined;
  useEffect(() => {
    if (unsent) setDraft((current) => current || unsent); // 새로 쓰던 글이 있으면 덮어쓰지 않는다
  }, [unsent, setDraft]);

  const previousMessages = turn?.status === "answered" || turn?.status === "restored"
    ? conversation.messages.slice(0, -2)
    : conversation.messages;
  const preview = turn?.status === "sending" ? turn.preview : undefined;
  return {
    petId,
    sessionId,
    turn,
    panel: preview ? restoredPanel({
      ...preview, messages: [], activeConditions: conversation.activeConditions, measurements: talk.measurements,
    }) : panel,
    selectionNotice: isMine ? talk.saveNotice ?? talk.selectionNotice : null,
    panelText,
    hideResults,
    isRestoring: Boolean(petId && owner && (!isMine || talk.isRestoring)),
    previousMessages,
    measurements: isMine ? talk.measurements : undefined,
    activeConditions: conversation.activeConditions,
    clear,
    stop() { stopTurn(); resumeSelectionSave(); },
    send: (text: string, preview?: WornPreview, location?: PlaceSearchLocation) =>
      send(text, undefined, apply, preview, undefined, location),
    approve(confirmation: ReplacementConfirmation) {
      if (getTalk().panel?.replacement?.offerRevision === confirmation.offerRevision) {
        return send("교체 승인", undefined, apply, undefined, confirmation);
      }
    },
    select,
    openStock,
    retry(resend: (text: string) => void) {
      if (!turn || getTalk().turn !== turn) return;
      if (turn.status === "failed" && turn.stock) return openStock(turn.stock);
      resend(unsent || turn.text);
    },
    refreshPanel: () => refreshPanel().catch(() => undefined),
    refreshReplacement: () => refreshPanel(true),
  };
}
