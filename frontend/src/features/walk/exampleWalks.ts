import type { WalkMember, WalkPlan } from "./types";

/** 예시 모임. 이름과 위치까지 들어 있어 화면에는 api.ts가 가려서 준다. */
export type StoredWalk = WalkPlan & {
  walkId: string;
  role: "host" | "guest" | null;
  members: (WalkMember & { weightBandKg: number })[];
  notice: string | null;
};

function at(daysLater: number, hour: number, minute = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysLater, hour, minute).toISOString();
}

/** API가 생기기 전에 화면을 보려고 넣은 예시 모임. 사진은 견종별 얼굴 그림을 빌려 쓴다. api.ts만 쓴다. */
export const exampleWalks = (): StoredWalk[] => [
  {
    walkId: "example-big", startsAt: at(2, 16), place: "위치 B", pace: "fast", minutes: 60, capacity: 4, weightLimit: "over10", allowsReactive: false, role: null,
    members: [
      { name: "바다", imageUrl: "/breed-test/shiba/face.webp", greeting: "friendly", isHost: true, weightBandKg: 14 },
      { name: "마루", imageUrl: "/breed-test/shiba-black/face.webp", greeting: "friendly", isHost: false, weightBandKg: 11 },
    ],
    notice: null,
  },
  {
    walkId: "example-small", startsAt: at(3, 14), place: "위치 A", pace: "slow", minutes: 40, capacity: 5, weightLimit: "upTo10", allowsReactive: false, role: null,
    members: [
      { name: "보리", imageUrl: "/breed-test/maltipoo-wavy/face.webp", greeting: "friendly", isHost: true, weightBandKg: 5 },
      { name: "두부", imageUrl: "/breed-test/maltese-trim/face.webp", greeting: "shy", isHost: false, weightBandKg: 3 },
      { name: "호두", imageUrl: "/breed-test/pomeranian-trim/face.webp", greeting: "friendly", isHost: false, weightBandKg: 4 },
    ],
    notice: "두부가 낯을 가려서 처음 5분은 조금 떨어져 걸어요.",
  },
  {
    walkId: "example-open", startsAt: at(6, 10, 30), place: "위치 C", pace: "normal", minutes: 20, capacity: 4, weightLimit: "any", allowsReactive: true, role: null,
    members: [{ name: "초코", imageUrl: "/breed-test/shih-tzu-trim/face.webp", greeting: "reactive", isHost: true, weightBandKg: 7 }],
    notice: null,
  },
];
