import type { FieldStep } from "@/components/dog-3d/AnimatedDogViewer";
import { socketUrlOf } from "@/lib/apiClient";

/** connecting 연결하는 중(끊겨서 다시 하는 중도), online 연결됨, elsewhere 다른 창에서 열어 끊김, closed 모임이 끝났거나 로그인이 풀려 다시 연결하지 않음 */
export type LiveStatus = "connecting" | "online" | "elsewhere" | "closed";

/** 서버가 보내는 말. 뜻은 docs/data-format/walk.md에 있다. */
type LiveMessage =
  | { type: "here"; me: string; members: { memberId: string; step: FieldStep | null }[] }
  | { type: "came" | "left"; memberId: string }
  | ({ type: "move"; memberId: string } & FieldStep)
  | { type: "said"; memberId: string; text: string }
  | { type: "refused"; reason: string };

type Handlers = {
  onStatus: (status: LiveStatus) => void;
  onMessage: (message: LiveMessage) => void;
  /** 로그인이 풀렸을 때 새로 받는다. 못 받으면 오류를 낸다. */
  renewLogin: () => Promise<unknown>;
};

// backend/app/walks/live.py의 닫는 번호
const LOGIN_NEEDED = 4401;
const NOT_MEMBER = 4404;
const OPENED_ELSEWHERE = 4409;
const RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000]; // 끊길 때마다 더 오래 쉬었다가 다시 연결한다

/** 들판에 있는 참가자들과 실시간으로 연결한다. 끊기면 저절로 다시 연결한다. */
export function connectWalk(walkId: string, { onStatus, onMessage, renewLogin }: Handlers) {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let misses = 0; // 잇따라 끊긴 횟수
  let isStopped = false;

  function stop(status: LiveStatus) {
    isStopped = true;
    onStatus(status);
  }

  function retry() {
    onStatus("connecting");
    timer = setTimeout(open, RETRY_MS[Math.min(misses++, RETRY_MS.length - 1)]);
  }

  async function onClosed(code: number) {
    if (isStopped) return;
    if (code === NOT_MEMBER) return stop("closed");
    if (code === OPENED_ELSEWHERE) return stop("elsewhere");
    if (code === LOGIN_NEEDED) {
      try {
        await renewLogin();
      } catch (error) {
        console.error("들판에 다시 연결하지 못했어요.", error);
        if (!isStopped) stop("closed");
        return;
      }
      if (isStopped) return;
    }
    retry();
  }

  function open() {
    const opened = new WebSocket(socketUrlOf(`/api/walks/${walkId}/live`));
    socket = opened;
    opened.onmessage = ({ data }) => {
      if (isStopped) return;
      const message = JSON.parse(data as string) as LiveMessage;
      if (message.type === "here") {
        misses = 0;
        onStatus("online");
      }
      onMessage(message);
    };
    opened.onclose = ({ code }) => void onClosed(code);
  }

  /** 보냈으면 true */
  function send(message: object): boolean {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  open();
  return {
    move: (step: FieldStep) => send({ type: "move", ...step }),
    say: (text: string) => send({ type: "say", text }),
    close() {
      isStopped = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
