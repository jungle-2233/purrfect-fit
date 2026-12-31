import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { monthsOn } from "@/lib/date";
import { withParticle } from "@/lib/particle";
import type { DrawReason, PenpalDog, PenpalThread, ReportReason } from "./types";

export const LETTER_MAX = 500;
/** 답장 대기를 포함한 동시 펜팔 수. 받은 첫 편지도 따로 이만큼 쌓인다. */
export const SLOT_MAX = 3;

export const REPORT_DETAIL_MAX = 200;
export const REPORT_REASONS: { code: ReportReason; label: string }[] = [
  { code: "abuse", label: "욕설이나 비방" },
  { code: "sexual", label: "성적인 내용" },
  { code: "contact", label: "원하지 않는 연락처나 만남 요구" },
  { code: "spam", label: "광고나 사기" },
  { code: "other", label: "그 밖의 이유" },
];

export const SUSPENDED_TEXT = "운영 기준에 따라 새 펜팔을 시작할 수 없어요.";

export const reportReasonText = (reason: ReportReason) => REPORT_REASONS.find(({ code }) => code === reason)?.label ?? "그 밖의 이유";

/** 관리자 화면에서 부르는 이름. 강아지를 지운 보호자는 이름이 없다. */
export const guardianName = (dogName: string | null) => (dogName ? `${dogName} 보호자` : "강아지를 지운 보호자");

/** 첫 편지를 쓸 때 고르는 질문 카드 */
export const QUESTIONS = ["산책할 때 꼭 챙기는 것은?", "제일 좋아하는 간식은?", "겨울옷은 어떻게 고르세요?"];

/** 내 강아지가 상대에게 보이는 모습. 서버가 상대의 강아지를 보낼 때와 같은 모양이다. */
export function toPenpalDog(dog: DogProfile, today: string): PenpalDog {
  return {
    petId: dog.petId,
    name: dog.name,
    breed: dog.breed,
    ageMonths: dog.birthDate === null ? null : monthsOn(dog.birthDate, today),
    weightBandKg: dog.weightKg === null ? null : Math.floor(dog.weightKg),
    imageUrl: dog.photoUrl,
    customModelId: null, // 참여하기 전 미리 보기는 사진만 쓴다
  };
}

/** 예: "말티즈 · 3살 · 4kg대". 모르는 값은 뺀다. */
export function dogFacts({ breed, ageMonths, weightBandKg }: PenpalDog): string {
  const age = ageMonths !== null && (ageMonths < 12 ? `${ageMonths}개월` : `${Math.floor(ageMonths / 12)}살`);
  const weight = weightBandKg !== null && (weightBandKg < 1 ? "1kg 미만" : `${weightBandKg}kg대`);
  return [breedName(breed), age, weight].filter(Boolean).join(" · ");
}

export function reasonText(reason: DrawReason, myName: string): string {
  const mine = withParticle(myName, "과", "와");
  if (reason === "breed") return `${mine} 견종이 같아요.`;
  if (reason === "weight") return `${mine} 몸무게가 비슷해요.`;
  return "새로운 친구를 골라 봤어요.";
}

/** 예: 10080 → "7일", 10 → "10분" */
export function limitText(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}일`;
  return minutes % 60 === 0 ? `${minutes / 60}시간` : `${minutes}분`;
}

/** 오늘, 어제, 그 밖에는 "1월 6일" */
export function dayText(iso: string, now: Date): string {
  const at = new Date(iso);
  const isSameDay = (daysAgo: number) =>
    at.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).toDateString();
  if (isSameDay(0)) return "오늘";
  return isSameDay(1) ? "어제" : `${at.getMonth() + 1}월 ${at.getDate()}일`;
}

/** 예: "어제 오후 8:10", "1월 6일 오전 9:05" */
export function timeText(iso: string, now: Date): string {
  return `${dayText(iso, now)} ${new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}`;
}

/** 내 펜팔 자리를 쓰는지. 받은 첫 편지는 답장하기 전까지, 끝난 펜팔은 언제나 자리를 쓰지 않는다. */
export const takesSlot = ({ status, isFirstMine }: PenpalThread) => status === "active" || (status === "waiting" && isFirstMine);

export const isUnread = ({ lastLetter }: PenpalThread) => !lastLetter.isMine && !lastLetter.isRead;

/** 편지함에서 상대 이름 아래에 적는 지금 상태 */
export function threadText(thread: PenpalThread, now: Date, isSuspended = false): string {
  const { status, isFirstMine, lastLetter } = thread;
  if (status === "ended") return "펜팔이 끝났어요";
  if (status === "waiting" && !isFirstMine && isSuspended) return "지금은 답장할 수 없어요";
  if (status === "waiting") return isFirstMine ? "답장을 기다리고 있어요" : "답장하면 펜팔이 돼요";
  const day = dayText(lastLetter.createdAt, now);
  if (lastLetter.isMine) return `${day} 편지를 보냈어요`;
  return lastLetter.isRead ? "답장을 써 보세요" : `${day} 편지가 왔어요`;
}
