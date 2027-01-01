import type { VetConsult, VetConsults } from "./consultTypes";

const TOPICS = { vomiting: "구토", diarrhea: "설사", skin: "피부", food: "금지 음식", vaccination: "예방접종" };

/** 예: "콩이 · 설사" */
export function consultTitle({ pet, topic }: VetConsult): string {
  return topic ? `${pet.name} · ${TOPICS[topic]}` : pet.name;
}

/** 답해야 할 상담(기한이 가까운 것부터), 맡을 수 있는 상담, 지난 상담으로 나눈다. */
export function groupConsults({ open, mine }: VetConsults) {
  return {
    writing: mine
      .filter(({ answerBy }) => answerBy !== null)
      .sort((a, b) => Date.parse(a.answerBy!) - Date.parse(b.answerBy!)),
    // 맡은 지 5시간이 지난 우리 상담은 두 목록에 모두 온다
    claimable: open.filter(({ isMine }) => !isMine),
    past: mine.filter(({ answerBy, consultId }) => answerBy === null && !open.some((one) => one.consultId === consultId)),
  };
}

/** 예: "3시간 20분 안에 답해 주세요". 기한이 지나도 다른 병원이 맡기 전이면 답할 수 있다. */
export function answerDeadline(answerBy: string, now: number): string {
  const left = Math.ceil((Date.parse(answerBy) - now) / 60_000);
  if (left <= 0) return "답할 시간이 지났어요";
  const hours = Math.floor(left / 60);
  const time = [hours && `${hours}시간`, left % 60 && `${left % 60}분`].filter(Boolean).join(" ");
  return `${time} 안에 답해 주세요`;
}

/** 지난 상담의 상태 */
export function pastLabel({ status }: VetConsult): string {
  if (status === "done") return "끝난 상담";
  return status === "asked" ? "다른 병원이 이어서 답해요" : "답변했어요";
}
