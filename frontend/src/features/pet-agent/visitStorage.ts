import { getAuthSnapshot, subscribeAuth } from "@/entities/session/sessionStore";
import { parseVisits, putVisit, type SavedVisit } from "./savedVisit";

// 상태는 이 탭의 sessionStorage에 두고, 방문 기록(history.state)에는 번호만 남긴다.
// 뒤로 가기로 오면 그 칸의 번호가 남아 있고, 메뉴를 눌러 새로 들어오면 번호가 없다.
const STORAGE_KEY = "purrfect-fit-pet-agent-visits-v1";
const HISTORY_KEY = "petAgentVisit";
const HIDE_STYLE_ID = "pet-agent-restoring";

function readVisits(): SavedVisit[] {
  try {
    return parseVisits(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return []; // 저장소를 막아 둔 브라우저
  }
}

function writeVisits(visits: SavedVisit[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(visits));
  } catch {
    // 저장하지 못하면 뒤로 왔을 때 추천 상품 화면으로 시작한다
  }
}

/** 지금 로그인한 사람과 고른 강아지 */
export function currentOwner(): string {
  const { session } = getAuthSnapshot();
  return JSON.stringify([session?.userId ?? null, session?.activePetId ?? null]);
}

export function newVisitId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** 뒤로 가기로 돌아온 방문이면 저장된 상태를 돌려준다 */
export function findReturningVisit(): SavedVisit | null {
  const id: unknown = window.history.state?.[HISTORY_KEY];
  const owner = currentOwner();
  return readVisits().find((visit) => visit.id === id && visit.owner === owner) ?? null;
}

/** 문서를 통째로 다시 연 경우, 새로고침이나 주소 입력이 아니라 뒤로 가기였는지 */
export function isBackForwardLoad(): boolean {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return entry?.type === "back_forward";
}

export function saveVisit(visit: SavedVisit) {
  writeVisits(putVisit(readVisits(), visit));
}

export function removeVisit(id: string) {
  writeVisits(readVisits().filter((visit) => visit.id !== id));
}

/** 지금 방문 기록 칸에 번호를 남긴다. 이 화면이 떠 있을 때만 부른다. */
export function markHistory(id: string) {
  if (window.history.state?.[HISTORY_KEY] === id) return;
  window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: id }, "");
}

// 로그아웃하거나 다른 강아지를 고르면 어느 화면에서든 이전 상태를 지운다
if (typeof window !== "undefined") {
  subscribeAuth(() => {
    const visits = readVisits();
    const kept = visits.filter((visit) => visit.owner === currentOwner());
    if (kept.length !== visits.length) writeVisits(kept);
  });
}

/**
 * 뒤로 가기가 문서를 새로 여는 경우(상품 페이지에서 새로고침한 뒤 등) 서버가 그린 추천 상품 화면이
 * 잠깐 보이지 않게 가리는 코드. 화면을 그리기 전에 실행된다. 문제가 생겨도 3초 뒤에는 보인다.
 */
export const HIDE_WHILE_RESTORING = `try{if(performance.getEntriesByType("navigation")[0].type==="back_forward"&&history.state&&history.state["${HISTORY_KEY}"]&&sessionStorage.getItem("${STORAGE_KEY}")){var s=document.createElement("style");s.id="${HIDE_STYLE_ID}";s.textContent="@keyframes pet-agent-hide{from,to{visibility:hidden}}[data-pet-agent]{animation:pet-agent-hide 3s}";document.head.appendChild(s)}}catch(e){}`;

export function showRestored() {
  document.getElementById(HIDE_STYLE_ID)?.remove();
}
