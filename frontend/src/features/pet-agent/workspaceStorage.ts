import { getAuthSnapshot, subscribeAuth } from "@/entities/session/sessionStore";
import { parseSaved, type SavedWorkspace } from "./savedWorkspace";

// 마지막에 보던 상태 하나를 이 탭의 sessionStorage에 둔다.
// 방문 기록(history.state)에는 다녀간 칸이라는 표시만 남겨, 뒤로·앞으로 왔을 때 스크롤까지 되살린다.
const STORAGE_KEY = "purrfect-fit-pet-agent-v3";
const CHAT_KEY = "purrfect-fit-pet-agent-chat";
const HISTORY_KEY = "petAgentVisited";
const HIDE_STYLE_ID = "pet-agent-restoring";

/** 지금 로그인한 사람과 고른 강아지 */
export function currentOwner(petId: string | null): string {
  const { session } = getAuthSnapshot();
  return JSON.stringify([session?.userId ?? null, session ? petId : null]);
}

/** 이 사람과 강아지로 마지막에 보던 상태 */
export function readSaved(owner: string): SavedWorkspace | null {
  try {
    const saved = parseSaved(sessionStorage.getItem(STORAGE_KEY));
    return saved?.owner === owner ? saved : null;
  } catch {
    return null; // 저장소를 막아 둔 브라우저
  }
}

export function writeSaved(saved: SavedWorkspace) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // 저장하지 못하면 다음에 추천 상품 화면으로 시작한다
  }
}

function readChatLocation(): { owner: string; sessionId: string; selections?: Record<string, string[]> } | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CHAT_KEY) ?? "null");
    return saved && typeof saved.owner === "string" && typeof saved.sessionId === "string"
      ? { owner: saved.owner, sessionId: saved.sessionId, selections: saved.selections }
      : null;
  } catch {
    return null;
  }
}

export function readChatSessionId(owner: string): string | undefined {
  const saved = readChatLocation();
  if (saved?.owner === owner) return saved.sessionId;
  if (saved) forgetChatSession(saved.owner);
}

export function readSelections(owner: string, sessionId: string) {
  const saved = readChatLocation();
  if (saved?.owner !== owner || saved.sessionId !== sessionId) return;
  const picks = saved.selections;
  if (picks && typeof picks === "object" && !Array.isArray(picks) &&
      Object.values(picks).every(ids => Array.isArray(ids) && ids.every(id => typeof id === "string"))) return picks;
}

export function rememberChatSession(owner: string, sessionId: string, selections?: Record<string, string[]>) {
  try {
    sessionStorage.setItem(CHAT_KEY, JSON.stringify({ owner, sessionId, selections }));
  } catch {
    // 이 페이지를 보고 있는 동안에는 메모리의 세션 ID로 이어갈 수 있다.
  }
}

export function forgetChatSession(owner: string) {
  try {
    if (readChatLocation()?.owner === owner) sessionStorage.removeItem(CHAT_KEY);
  } catch {
    // 브라우저가 저장소를 막았으면 기록이 없다.
  }
}

// 로그아웃하거나 다른 강아지를 고르면 어느 화면에서든 이전 상태를 지운다
if (typeof window !== "undefined") {
  subscribeAuth(() => {
    const { session } = getAuthSnapshot();
    try {
      const chat = readChatLocation();
      if (chat && JSON.parse(chat.owner)[0] !== (session?.userId ?? null)) {
        forgetChatSession(chat.owner);
      }
      const saved = parseSaved(sessionStorage.getItem(STORAGE_KEY));
      if (!saved) return;
      const [ownerUserId] = JSON.parse(saved.owner);
      if (ownerUserId === (session?.userId ?? null)) return;
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // 저장소를 막아 둔 브라우저에는 지울 것도 없다
    }
  });
}

/** 지금 방문 기록 칸에 다녀갔다고 표시한다. 이 화면이 떠 있을 때만 부른다. */
export function markHistory() {
  if (window.history.state?.[HISTORY_KEY] === true) return;
  window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: true }, "");
}

/** 뒤로·앞으로 가기로 돌아왔는지. 메뉴나 링크로 새로 들어온 칸에는 표시가 없다. */
export function isBackForward(isDocumentLoad: boolean): boolean {
  const mark: unknown = window.history.state?.[HISTORY_KEY];
  if (!isDocumentLoad) return mark === true;
  // 새로고침해도 표시는 남으므로 문서를 어떻게 열었는지도 본다
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return mark === "reopened" || (mark === true && entry?.type === "back_forward");
}

function storedText(): string {
  try {
    return JSON.stringify([{ ...sessionStorage }, { ...localStorage }]);
  } catch {
    return "";
  }
}

/**
 * 주소를 입력해 나갔다가 뒤로 오면 브라우저가 떠날 때의 화면을 그대로 꺼내 보여 주기도 한다.
 * 그사이 로그아웃했거나 여기서 다른 것을 골랐으면 옛 화면이므로 다시 연다.
 */
export function reopenWhenStale(): () => void {
  let textOnLeave: string | null = null;
  const onHide = () => {
    textOnLeave = storedText();
  };
  const onShow = (event: PageTransitionEvent) => {
    if (!event.persisted || textOnLeave === storedText()) return;
    window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: "reopened" }, "");
    window.location.reload();
  };
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  return () => {
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
  };
}

/**
 * 문서를 새로 열 때(새로고침, 주소 입력 등) 서버가 그린 추천 상품 화면이 잠깐 보이지 않게 가리는 코드.
 * 화면을 그리기 전에 실행된다. 문제가 생겨도 3초 뒤에는 보인다.
 */
export const HIDE_WHILE_RESTORING = `try{if(sessionStorage.getItem("${STORAGE_KEY}")){var s=document.createElement("style");s.id="${HIDE_STYLE_ID}";s.textContent="@keyframes pet-agent-hide{from,to{visibility:hidden}}[data-pet-agent]{animation:pet-agent-hide 3s}";document.head.appendChild(s)}}catch(e){}`;

export function showRestored() {
  document.getElementById(HIDE_STYLE_ID)?.remove();
}
