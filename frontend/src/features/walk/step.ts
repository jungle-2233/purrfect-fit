import type { FieldParty, FieldStep } from "@/components/dog-3d/AnimatedDogViewer";
import type { LivePlay, LiveStroll } from "./live";

const EVERY_MS = 120; // 자리를 알리는 간격
const MOVED = 0.02; // 이보다 적게(m) 움직였으면 알리지 않는다
const TURNED = 0.05; // 이보다 적게(라디안) 돌았으면 알리지 않는다
const TOGETHER = 5; // 이만큼(m) 안에 있으면 같이 있는 것으로 본다
const BESIDE = 1.1; // 곁에 설 때 떨어지는 거리(m)
const LONGEST_PLAY = 18; // 가장 긴 놀이도 이 안에(초) 끝난다

type Send = (step: FieldStep) => boolean;

/**
 * 내 강아지가 움직였을 때만, 너무 잦지 않게 알린다. send는 보냈으면 true를 돌려준다.
 * 다른 강아지와 노는 동안(null)에는 모두 같은 놀이를 보므로 알리지 않고, 다 놀거나 보호자가 움직이면 다시 알린다.
 */
export function createSharer(send: Send) {
  let sent: FieldStep | null = null;
  let sentAt = -Infinity;
  return (here: FieldStep | null, now: number) => {
    if (!here) sent = null;
    if (!here || now - sentAt < EVERY_MS) return;
    const step = { ...here, yaw: Math.atan2(Math.sin(here.yaw), Math.cos(here.yaw)) }; // 여러 바퀴 돌아도 -π~π로
    const isMine = sent?.auto && !step.auto; // 보호자가 움직이기 시작했으면 거의 안 움직였어도 알린다
    if (sent && !isMine && sent.fast === step.fast && Math.hypot(step.x - sent.x, step.z - sent.z) < MOVED && Math.abs(step.yaw - sent.yaw) < TURNED) return;
    sentAt = now;
    if (send(step)) sent = step;
  };
}

/** 먼저 와 있는 친구들이 멀리 있으면 그 곁의 자리. 이미 같이 있거나 아무도 없으면 null */
export function besideOf(friends: FieldStep[], me: { x: number; z: number }, random = Math.random): { x: number; z: number } | null {
  if (friends.length === 0 || friends.some(({ x, z }) => Math.hypot(x - me.x, z - me.z) < TOGETHER)) return null;
  const angle = random() * Math.PI * 2;
  return { x: friends[0].x + Math.sin(angle) * BESIDE, z: friends[0].z + Math.cos(angle) * BESIDE };
}

/**
 * 서버가 알려 준 친구들의 자리와 3D 들판을 잇는다. 연결과 3D 가운데 무엇이 먼저 준비돼도 된다.
 * 먼저 온 친구가 있으면 처음 한 번 그 곁으로 가고, 내가 먼저 왔으면 친구가 내 곁으로 온다.
 */
export function createMeeting() {
  const steps = new Map<string, FieldStep>();
  const strolls = new Map<string, LiveStroll>(); // 보호자가 없는 강아지들의 자리
  let party: FieldParty | null = null;
  let share: ReturnType<typeof createSharer> | null = null;
  let isSettled = false;
  let me: string | null = null;
  let plays: { play: LivePlay; at: number }[] = []; // 3D가 열리기 전에 온 놀이도 기억한다

  function meet() {
    if (!party || !share || isSettled) return;
    isSettled = true;
    const here = party.here(), spot = here && besideOf([...steps.values()], here);
    if (spot) party.moveTo(spot);
  }

  function show({ play, at }: { play: LivePlay; at: number }) {
    party?.play({ ...play, dogs: play.dogs.map((id) => (id === me ? null : id)), ago: play.ago + (performance.now() - at) / 1000 });
  }

  return {
    /** 3D 들판이 열렸다. 닫히면 null */
    open(next: FieldParty | null) {
      party = next;
      for (const [id, step] of steps) party?.lead(id, step);
      for (const [id, stroll] of strolls) party?.stroll(id, stroll);
      meet();
      plays.forEach(show);
    },
    /** 서버에 연결됐다. id는 내 참가 번호, friends는 먼저 와 있던 친구들의 자리, now는 지금 벌어지는 놀이들, around는 보호자가 없는 강아지들의 자리 */
    connect(send: Send, id: string, friends: [id: string, step: FieldStep][], now: LivePlay[], around: LiveStroll[]) {
      me = id;
      share = createSharer(send);
      for (const [friend, step] of friends) this.lead(friend, step);
      strolls.clear();
      around.forEach((stroll) => this.stroll(stroll));
      meet();
      now.forEach((play) => this.play(play));
    },
    /** 강아지끼리 노는 놀이가 시작됐다 */
    play(play: LivePlay) {
      for (const id of play.dogs) strolls.delete(id);
      const next = { play, at: performance.now() };
      plays = [...plays.filter(({ at }) => next.at - at < LONGEST_PLAY * 1000), next];
      show(next);
    },
    /** 보호자가 없는 강아지가 거닌다. 내 강아지는 내가 움직이므로 넘긴다 */
    stroll(stroll: LiveStroll) {
      if (stroll.memberId === me) return;
      strolls.set(stroll.memberId, stroll);
      party?.stroll(stroll.memberId, stroll);
    },
    /** 카메라가 보는 쪽(라디안). 3D 들판이 없으면 null */
    get ahead() { return party?.ahead ?? null; },
    /** 연결이 끊긴 동안에는 친구들이 그 자리에 있는다. */
    disconnect() {
      share = null;
      plays = [];
      for (const id of [...steps.keys()]) this.lead(id, null);
    },
    /** 친구가 움직였다. 나갔으면 null */
    lead(id: string, step: FieldStep | null) {
      strolls.delete(id);
      if (step) steps.set(id, step);
      else steps.delete(id);
      if (!step?.auto) plays = plays.filter(({ play }) => !play.dogs.includes(id)); // 그 친구가 놀이에서 빠졌다
      party?.lead(id, step);
    },
    /** 들판을 그릴 때마다 */
    frame(now: number) {
      if (party) share?.(party.here(), now);
    },
  };
}
