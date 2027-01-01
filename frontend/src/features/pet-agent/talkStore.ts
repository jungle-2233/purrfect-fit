import { getAuthSnapshot, subscribeAuth } from "@/entities/session/sessionStore";
import type { ChatMessage, ShoppingTurnResponse } from "./types";
import type { TablePreview, TurnProgress, TurnUpdate } from "./shoppingApi";
import type { SoldOutCartOption } from "./cartStock";

// 대화 화면 밖에 두어, 다른 화면을 보는 동안에도 답을 기다린다. 새로고침하거나 탭을 닫으면 사라진다.
// 모든 화면이 불러오는 파일이라 서버 호출 코드(api.ts)는 가져오지 않는다.

/** unsent: 저장이 충돌해 처리되지 못한 질문. 화면을 옮겨도 잃지 않도록 여기에 두고, 자동으로 다시 보내지 않는다. */
export type Turn =
  | { status: "needs_profile"; text: string }
  | { status: "sending"; text: string; progress: TurnProgress[]; guidance?: string; preview?: TablePreview }
  | { status: "answered"; text: string; answer: ShoppingTurnResponse }
  | { status: "restored"; text: string; reply: string; unsent?: string }
  | { status: "failed"; text: string; message: string; unsent?: string; stock?: SoldOutCartOption };

export interface Conversation {
  messages: ChatMessage[];
  activeConditions: string[];
}

interface Talk {
  measurements?: ShoppingTurnResponse["measurements"];
  /** 로그인한 사람과 강아지. 다르면 남의 대화이므로 보여 주지 않는다. */
  owner: string | null;
  petId: string | null;
  turn: Turn | null;
  /** 보여 줄 상품 목록. 되묻는 답이 와도 앞에서 찾은 상품은 남는다. */
  panel: ShoppingTurnResponse | null;
  selectionNotice?: string | null;
  saveNotice?: string | null;
  /** panel의 상품을 찾은 질문. 아이 정보가 바뀌면 이 질문을 다시 보낸다. */
  panelText: string;
  conversation: Conversation;
  sessionId?: string;
  isRestoring: boolean;
}

export const NO_CONVERSATION: Conversation = { messages: [], activeConditions: [] };
export const NO_TALK: Talk = { owner: null, petId: null, turn: null, panel: null, panelText: "", conversation: NO_CONVERSATION, isRestoring: false };

let talk = NO_TALK;
let turnBefore: Turn | null = null; // 보내기 전 화면. 멈추면 여기로 돌아간다
let request: AbortController | null = null; // 답이나 지난 대화를 기다리는 요청. 한 번에 하나뿐이다
let viewers = 0; // 떠 있는 대화 화면 수
const listeners = new Set<() => void>();

export const getTalk = () => talk;
export const isTalkOpen = () => viewers > 0;

export function subscribeTalk(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function patchTalk(change: Partial<Talk>) {
  talk = { ...talk, ...change };
  listeners.forEach((listener) => listener());
}

/** 기다리던 요청을 그만두고 새 요청을 시작한다. */
export function startRequest(): AbortSignal {
  request?.abort();
  request = new AbortController();
  return request.signal;
}

export function resetTalk(next: Partial<Talk> = {}) {
  request?.abort();
  patchTalk({ ...NO_TALK, sessionId: undefined, measurements: undefined, selectionNotice: null, saveNotice: null, ...next });
}

export function markSending(text: string) {
  turnBefore = talk.turn;
  patchTalk({ turn: { status: "sending", text, progress: [] }, isRestoring: false });
}

export function progressKey(event: TurnProgress) {
  return typeof event === "string" ? event : `${event.kind}:${event.target}`;
}

export function showTurnProgress(signal: AbortSignal, event: TurnUpdate) {
  const { turn } = talk;
  if (signal.aborted || signal !== request?.signal || turn?.status !== "sending") return;

  // 중간 결과는 전송 중에만 보인다. 확정한 표와 세션은 중단하거나 실패해도 유지한다.
  if (typeof event !== "string" && event.kind === "guidance") {
    return patchTalk({ turn: { ...turn, guidance: event.text } });
  }
  if (typeof event !== "string" && event.kind === "tablePreview") {
    const session = talk.sessionId ?? turn.preview?.sessionId;
    if (event.petId !== talk.petId || (session && session !== event.sessionId)) return;
    return patchTalk({ turn: { ...turn, preview: event } });
  }

  const key = progressKey(event);
  const index = turn.progress.findIndex(item => progressKey(item) === key);
  const progress = [...turn.progress];
  if (index < 0) progress.push(event);
  else progress[index] = event;
  patchTalk({ turn: { ...turn, progress } });
}

/** 답을 그만 기다리고 보내기 전으로 돌아간다. 이미 보낸 요청은 서버에서 끝까지 처리될 수 있다. */
export function stopTurn() {
  if (!isTalkOpen()) return resetTalk();
  request?.abort();
  patchTalk({ turn: turnBefore });
}

/** 대화 화면이 뜰 때 부른다. 돌려준 함수는 떠날 때 부른다. */
export function enterTalk() {
  viewers += 1;
  return () => {
    viewers -= 1;
    // 이미 본 답은 남기지 않는다. 다시 오면 서버에 저장된 대화를 불러온다. 곧바로 다시 뜨는 화면은 떠난 것이 아니다.
    queueMicrotask(() => {
      if (!isTalkOpen() && talk.turn?.status !== "sending") resetTalk();
    });
  };
}

// 로그아웃하거나 다른 사람이 로그인하면 어느 화면에서든 그만 기다린다
if (typeof window !== "undefined") {
  subscribeAuth(() => {
    if (talk.owner && JSON.parse(talk.owner)[0] !== (getAuthSnapshot().session?.userId ?? null)) resetTalk();
  });
}
