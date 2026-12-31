import { exampleWalks, type StoredWalk } from "./exampleWalks";
import { blockReason, startError } from "./text";
import type { Temper, Walk, WalkPlan, WalkState } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 산책 모임 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
let temper: Temper | null = null;
let stored: StoredWalk[] = exampleWalks();

/** 확정되기 전에는 정확한 위치, 이름과 사진, 공지를 빼고 준다. */
function toWalk({ members, place, notice, ...walk }: StoredWalk): Walk {
  return {
    ...walk,
    dogs: members.map(({ weightBandKg, greeting }) => ({ weightBandKg, greeting })),
    confirmed: walk.role && { place, notice, members: members.map(({ name, imageUrl, greeting, isHost }) => ({ name, imageUrl, greeting, isHost })) },
  };
}

async function answer(change?: () => void): Promise<WalkState> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  change?.();
  const walks = stored.map(toWalk).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { temper, walks };
}

const edit = (walkId: string, change: Partial<StoredWalk>) => {
  stored = stored.map((walk) => (walk.walkId === walkId ? { ...walk, ...change } : walk));
};

export const fetchWalks = () => answer();

export const saveTemper = (next: Temper) => answer(() => { temper = next; });

export const joinWalk = (walkId: string, weightKg: number | null) => answer(() => {
  const walk = stored.find((other) => other.walkId === walkId);
  if (!walk || walk.role || !temper || blockReason(toWalk(walk), weightKg, temper)) throw new Error("신청할 수 없는 모임이에요.");
  edit(walkId, { role: "guest" });
});

export const leaveWalk = (walkId: string) => answer(() => edit(walkId, { role: null }));

/** 한 사람이 끝나지 않은 모임을 하나만 연다. */
export const openWalk = (walkId: string, plan: WalkPlan) => answer(() => {
  if (!temper || stored.some(({ role }) => role === "host") || startError(plan.startsAt, new Date())) throw new Error("모임을 열 수 없어요.");
  stored = [...stored, { ...plan, walkId, role: "host", members: [], notice: null }];
});

export const cancelWalk = (walkId: string) => answer(() => { stored = stored.filter((walk) => walk.walkId !== walkId); });

export const sendNotice = (walkId: string, notice: string) => answer(() => edit(walkId, { notice }));
