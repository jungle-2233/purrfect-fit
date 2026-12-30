import type { PenpalLetter, PenpalState, PenpalThread } from "./types";

/** API가 생기기 전에 화면을 보려고 넣은 예시 상대. api.ts만 쓴다. 뽑는 차례대로 나온다. */
export const EXAMPLE_DRAWS: NonNullable<PenpalState["drawn"]>[] = [
  { dog: { petId: "example-dubu", name: "두부", breed: "poodle", ageMonths: 50, weightBandKg: 4, imageUrl: "/groom/bear.webp" }, reason: "weight" },
  { dog: { petId: "example-gureum", name: "구름", breed: "maltese", ageMonths: 27, weightBandKg: 3, imageUrl: "/groom/baby.webp" }, reason: "breed" },
  { dog: { petId: "example-haru", name: "하루", breed: "bichon", ageMonths: 8, weightBandKg: 5, imageUrl: "/groom/bob.webp" }, reason: "weight" },
  { dog: { petId: "example-moka", name: "모카", breed: "poodle", ageMonths: 86, weightBandKg: 7, imageUrl: "/groom/poodle.webp" }, reason: "random" },
];

type ExampleThread = { thread: PenpalThread; letters: PenpalLetter[] };

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** 편지함에 넣어 둘 예시: 답장이 온 펜팔, 받은 첫 편지, 상대가 끝낸 펜팔 하나씩 */
export function exampleThreads(myName: string): ExampleThread[] {
  const [mine, theirs, first, old, last] = [1200, 40, 130, 5800, 4300].map(minutesAgo);
  return [
    {
      thread: {
        penpalId: "example-penpal-bori", status: "active", isFirstMine: true, replyDueAt: minutesAgo(-8880), viewableUntil: null,
        dog: { petId: "example-bori", name: "보리", breed: "bichon", ageMonths: 31, weightBandKg: 5, imageUrl: "/groom/teddy.webp" },
        lastLetter: { isMine: false, isRead: false, createdAt: theirs },
      },
      letters: [
        { letterId: "example-letter-1", isMine: true, createdAt: mine, body: "저희는 산책할 때 물병을 꼭 챙겨요. 보리는 어떤 산책을 좋아하나요?" },
        { letterId: "example-letter-2", isMine: false, createdAt: theirs, body: `반가워요! 보리는 풀 냄새 맡는 걸 좋아해서 간식도 꼭 챙겨요. ${myName} 보호자님은 겨울옷을 어떻게 고르셨어요?` },
      ],
    },
    {
      thread: {
        penpalId: "example-penpal-choco", status: "waiting", isFirstMine: false, replyDueAt: minutesAgo(-9950), viewableUntil: null,
        dog: { petId: "example-choco", name: "초코", breed: "poodle", ageMonths: 62, weightBandKg: 6, imageUrl: "/groom/bun.webp" },
        lastLetter: { isMine: false, isRead: false, createdAt: first },
      },
      letters: [
        { letterId: "example-letter-3", isMine: false, createdAt: first, body: "안녕하세요, 초코 보호자예요. 초코는 고구마 간식을 제일 좋아해요. 제일 좋아하는 간식이 뭐예요?" },
      ],
    },
    {
      thread: {
        penpalId: "example-penpal-hodu", status: "ended", isFirstMine: true, replyDueAt: minutesAgo(-4280), viewableUntil: minutesAgo(-41760),
        dog: { petId: "example-hodu", name: "호두", breed: "maltipoo", ageMonths: 40, weightBandKg: 4, imageUrl: "/groom/lamb.webp" },
        lastLetter: { isMine: false, isRead: true, createdAt: last },
      },
      letters: [
        { letterId: "example-letter-4", isMine: true, createdAt: old, body: "호두는 목욕을 좋아하나요? 저희는 늘 도망가요." },
        { letterId: "example-letter-5", isMine: false, createdAt: last, body: "호두도 물소리만 들으면 숨어요. 간식을 하나 주면 조금 나아져요." },
      ],
    },
  ];
}
