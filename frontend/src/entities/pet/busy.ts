import { fetchWithLogin } from "@/lib/apiClient";

/** 3D 서버가 바쁘다. 실패한 것이 아니라서 조금 뒤에 다시 부탁하면 된다. */
export class BusyError extends Error {}

const FIRST_WAIT_MS = 5_000; // 다시 부탁하기까지. 사진을 통째로 다시 보내는 일이라 거절될 때마다 두 배로 늘린다
const MAX_WAIT_MS = 60_000;
const MAX_TRIES = 60; // 약 1시간

/** fetchWithLogin과 같지만, 바쁘다는 답(503)을 받거나 제때 답이 없으면(AbortSignal.timeout) BusyError를 낸다. */
export async function fetchOrBusy(url: string, options: RequestInit): Promise<Response> {
  try {
    const response = await fetchWithLogin(url, options);
    if (response.status !== 503) return response;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "TimeoutError")) throw error;
  }
  throw new BusyError("3D를 만들려는 사람이 많아요.");
}

/** 바쁘다고 하면 간격을 늘려 가며 다시 한다. 더 기다릴 까닭이 없어지면(isStopped) 그만두고 null을 준다. */
export async function untilTaken<T>(work: () => Promise<T>, isStopped: () => boolean): Promise<T | null> {
  let wait = FIRST_WAIT_MS;
  for (let tries = 1; ; tries++) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof BusyError) || tries >= MAX_TRIES) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (isStopped()) return null;
    wait = Math.min(wait * 2, MAX_WAIT_MS);
  }
}
