import { useEffect, useRef, useState } from "react";
import { connectWalk, type LiveStatus, type Refusal } from "../live";
import type { Worn } from "../outfit";
import { createMeeting } from "../step";

/** 채팅 한 줄 */
export type Line = { id: number; memberId: string; text: string };

const KEEP = 50; // 남겨 두는 채팅 줄 수. 서버에는 저장하지 않는다
const without = (ids: ReadonlySet<string>, gone: string) => new Set([...ids].filter((id) => id !== gone));

/** 들판에 지금 들어와 있는 참가자와 채팅. refresh는 모임을 다시 받는다. 다른 참가자가 들어오거나 나갔거나, 모임이 끝났거나, 로그인이 풀렸을 때 부른다. worn은 내 강아지가 입은 옷이고, 갈아입었을 때만 새 객체를 넘긴다. */
export function useWalkLive(walkId: string, refresh: () => Promise<void>, worn: Worn | null) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [me, setMe] = useState<string | null>(null);
  const [online, setOnline] = useState<ReadonlySet<string>>(new Set());
  /** 참가자마다 입고 온 옷. 연결이 끊기거나 나가도 입던 대로 둔다. */
  const [outfits, setOutfits] = useState<Record<string, Worn | null>>({});
  const [lines, setLines] = useState<Line[]>([]);
  const [refused, setRefused] = useState<Refusal | null>(null);
  /** 자리 소식은 1초에 여러 번 와서, 화면을 다시 그리지 않고 3D에 바로 넘긴다. */
  const [meeting] = useState(createMeeting);
  const live = useRef<ReturnType<typeof connectWalk> | null>(null);

  useEffect(() => {
    let lineId = 0;
    const tryRefresh = () => void refresh().catch((error: unknown) => console.error("모임을 다시 불러오지 못했어요.", error));
    const connected = connectWalk(walkId, {
      renewLogin: refresh,
      onStatus: (next) => {
        setStatus(next);
        if (next === "closed") tryRefresh(); // 끝났거나 취소된 모임이면 그 안내로 바뀐다
        if (next === "online") return;
        meeting.disconnect();
        setOnline(new Set());
      },
      onMessage: (message) => {
        if (message.type === "here") {
          setMe(message.me);
          setOnline(new Set(message.members.map(({ memberId }) => memberId)));
          setOutfits((before) => ({ ...before, ...Object.fromEntries(message.members.map(({ memberId, outfit }) => [memberId, outfit])) }));
          meeting.connect(connected.move, message.me, message.members.flatMap(({ memberId, step }) => (step ? [[memberId, step]] : [])), message.plays, message.strolls);
        } else if (message.type === "came") {
          setOnline((before) => new Set([...before, message.memberId]));
          tryRefresh(); // 방금 신청한 친구일 수 있다
        } else if (message.type === "left") {
          setOnline((before) => without(before, message.memberId));
          meeting.lead(message.memberId, null);
          tryRefresh(); // 참가를 취소한 친구일 수 있다
        } else if (message.type === "move") {
          const { memberId, x, z, yaw, fast, auto } = message;
          meeting.lead(memberId, { x, z, yaw, fast, auto });
        } else if (message.type === "play") {
          meeting.play(message);
          setRefused(null);
        } else if (message.type === "stroll") {
          meeting.stroll(message);
        } else if (message.type === "wore") {
          const { memberId, outfit } = message;
          setOutfits((before) => ({ ...before, [memberId]: outfit }));
        } else if (message.type === "said") {
          const { memberId, text } = message;
          setRefused(null);
          setLines((before) => [...before, { id: ++lineId, memberId, text }].slice(-KEEP));
        } else if (message.type === "refused") setRefused(message.reason);
      },
    });
    live.current = connected;
    return () => {
      live.current = null;
      connected.close();
      meeting.disconnect();
    };
  }, [walkId, refresh, meeting]);

  useEffect(() => {
    if (status === "online") live.current?.wear(worn); // 다시 연결됐을 때도 새로 알린다
  }, [status, worn]);

  return {
    status,
    /** 내 참가 번호. 아직 연결되지 않았으면 null */
    me,
    /** 지금 들어와 있는 다른 참가자들 */
    online,
    outfits,
    lines,
    /** 서버가 마지막으로 못 해 준 일. 없으면 null */
    refused,
    meeting,
    /** 카메라가 보는 쪽으로 공을 던진다 */
    throwBall() {
      if (meeting.ahead !== null) live.current?.throwBall(meeting.ahead);
    },
    /** 줄을 꺼내 가까운 강아지와 당긴다 */
    tug: () => void live.current?.tug(),
    /** 보냈으면 true. 서버가 돌려준 뒤에 lines에 나온다. */
    say: (text: string) => live.current?.say(text) ?? false,
  };
}
