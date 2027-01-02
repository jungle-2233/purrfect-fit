import { ApiError, apiRequest } from "@/lib/apiClient";
import type { Temper, WalkPlan, WalkReportReason, WalkState } from "./types";

const URL = "/api/walks";

const request = (path: string, method = "GET", body?: unknown) =>
  apiRequest<WalkState>(`${URL}${path}`, { method, body, cache: "no-store" });

export const fetchWalks = (petId: string) => request(`?petId=${encodeURIComponent(petId)}`);

export const saveTemper = (petId: string, temper: Temper) => request("/temper", "PUT", { petId, ...temper });

/** 신청하면 바로 확정된다. 만 19세 이상인지 확인한 뒤에 부른다. */
export const joinWalk = (petId: string, walkId: string) => request(`/${walkId}/join`, "POST", { petId, isAdult: true });

export const leaveWalk = (walkId: string) => request(`/${walkId}/leave`, "POST");

/** 같은 walkId로 다시 보내면 모임이 하나만 생긴다. 만 19세 이상인지 확인한 뒤에 부른다. */
export const openWalk = (petId: string, walkId: string, plan: WalkPlan) => request("", "POST", { petId, walkId, isAdult: true, ...plan });

export const cancelWalk = (walkId: string) => request(`/${walkId}/cancel`, "POST");

/** 같은 noticeId로 다시 보내면 공지가 하나만 생긴다. */
export const sendNotice = (walkId: string, noticeId: string, body: string) => request(`/${walkId}/notices`, "POST", { noticeId, body });

/** 펜팔 중이면 펜팔도 끝난다. */
export const blockMember = (walkId: string, memberId: string) => request(`/${walkId}/members/${memberId}/block`, "POST");

/** 차단도 함께 된다. 한 모임에서 같은 사람은 한 번만 저장된다. */
export const reportMember = (walkId: string, memberId: string, report: { reason: WalkReportReason; detail: string | null }) =>
  request(`/${walkId}/members/${memberId}/report`, "POST", report);

/** 다시 눌러도 되지 않는 실패. 그사이 모임이 바뀐 것이라 목록을 다시 가져와야 한다. */
export const isRefused = (error: unknown): error is ApiError => error instanceof ApiError && (error.status === 409 || error.status === 404);

/** 보호자에게 보여 줄 안내. 서버가 까닭을 알려 주면 그대로 쓰고, 아니면 fallback을 쓴다. */
export function failureText(error: unknown, fallback: string): string {
  if (isRefused(error)) return error.message;
  return error instanceof ApiError && error.status === 401 ? "로그인이 풀렸어요. 다시 로그인해 주세요." : fallback;
}
