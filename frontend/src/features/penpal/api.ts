import { ApiError, apiRequest } from "@/lib/apiClient";
import { keepPhotoUrl } from "./photoUrls";
import type { LetterDraft, PenpalLetter, PenpalState, ReportDraft } from "./types";

const URL = "/api/penpals";

/** 상태 전체를 받는다. 사진 주소는 부를 때마다 바뀌어, 쓰던 주소를 이어 쓴다. */
async function requestState(path = "", method = "GET", body?: unknown): Promise<PenpalState> {
  const state = await apiRequest<PenpalState>(`${URL}${path}`, { method, body, cache: "no-store" });
  const { drawn, threads } = state;
  return {
    ...state,
    drawn: drawn && { ...drawn, dog: keepPhotoUrl(drawn.dog) },
    threads: threads.map((thread) => ({ ...thread, dog: keepPhotoUrl(thread.dog) })),
  };
}

export const fetchPenpal = () => requestState();

/** 참여를 켠다. 처음 켤 때는 만 19세 이상인지 확인한 뒤 isAdult를 넘긴다. */
export const joinPenpal = (isAdult?: true) => requestState("/join", "POST", { isAdult });

/** 참여를 끈다. 새 연결만 멈추고 하던 펜팔은 남는다. */
export const leavePenpal = () => requestState("/leave", "POST");

export const redrawPenpal = () => requestState("/redraw", "POST");

/** 지금 뽑힌 상대에게 첫 편지를 보낸다. */
export const sendFirstLetter = (petId: string, draft: LetterDraft) => requestState("", "POST", { petId, ...draft });

/** 주고받은 편지를 오래된 것부터 가져온다. */
export const fetchLetters = (penpalId: string) => apiRequest<PenpalLetter[]>(`${URL}/${penpalId}/letters`, { cache: "no-store" });

/** letterId의 편지까지 읽은 것으로 바꾼다. 그 편지의 종 알림도 읽은 것이 된다. */
export const markRead = (penpalId: string, letterId: string) =>
  apiRequest<void>(`${URL}/${penpalId}/read`, { method: "PATCH", body: { letterId } });

/** 답장을 보낸다. 받은 첫 편지에 답장하면 펜팔이 된다. */
export const sendReply = (penpalId: string, draft: LetterDraft) =>
  apiRequest<PenpalLetter>(`${URL}/${penpalId}/letters`, { method: "POST", body: draft });

/** 펜팔을 마친다. 받은 첫 편지면 거절이 된다. 어느 쪽인지는 서버가 정한다. */
export const endPenpal = (penpalId: string) => requestState(`/${penpalId}/end`, "POST");

/** 상대를 차단한다. 진행 중인 펜팔도 끝난다. */
export const blockPenpal = (penpalId: string) => requestState(`/${penpalId}/block`, "POST");

/** 지금까지의 편지와 함께 상대를 신고한다. 차단도 함께 된다. */
export const reportPenpal = (penpalId: string, report: ReportDraft) => requestState(`/${penpalId}/report`, "POST", report);

/** 다시 눌러도 되지 않는 실패. 그사이 상태가 바뀐 것이라 상태를 다시 가져와야 한다. */
export const isRefused = (error: unknown): error is ApiError => error instanceof ApiError && (error.status === 409 || error.status === 404);

/** 보호자에게 보여 줄 안내. 서버가 까닭을 알려 주면 그대로 쓰고, 아니면 fallback을 쓴다. */
export function failureText(error: unknown, fallback: string): string {
  if (isRefused(error)) return error.message;
  return error instanceof ApiError && error.status === 401 ? "로그인이 풀렸어요. 다시 로그인해 주세요." : fallback;
}
