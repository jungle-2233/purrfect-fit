import type { Verdict } from "./types";

type Text = { badge: string; title: string; body: string };

/** 받침이 있으면 '이', 없으면 '가'를 붙인다. 한글이 아니면 둘 다 적는다. */
function withSubject(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}이(가)`;
  return word + (code % 28 > 0 ? "이" : "가");
}

export function verdictText(verdict: Verdict, dog: { name: string; allergies: string[] }): Text {
  const allergens = withSubject(dog.allergies.join(", "));
  const quoted = "names" in verdict ? verdict.names.map((name) => `‘${name}’`).join(", ") : "";

  switch (verdict.status) {
    case "safe":
      return {
        badge: "안전 확인",
        title: `${withSubject(dog.name)} 피해야 할 ${allergens} 없어요`,
        body: `원료 ${verdict.count}개를 모두 읽고 확인했어요.\n상품에 적힌 원료만 보고 판정한 결과예요.`,
      };
    case "has":
      return {
        badge: "포함",
        title: `${withSubject(dog.name)} 피해야 할 ${withSubject(verdict.allergies.join(", "))} 들어 있어요`,
        body: `상품에 적힌 원료 · ${quoted}\n${dog.name}에게 먹이지 마세요.`,
      };
    case "check": {
      if (verdict.reason === "unreadable") {
        return {
          badge: "미확인",
          title: "원료를 확인할 수 없어요",
          body: "상품에 원료 이름이 적혀 있지 않아요.\n먹이기 전에 판매자에게 확인해 주세요.",
        };
      }
      const why = verdict.reason === "allergy" ? "아직 비교하지 못하는 알레르기" : "확인하지 못한 원료";
      return {
        badge: "미확인",
        title: `${allergens} 들었는지 확인할 수 없어요`,
        body: `${why} · ${quoted}\n먹이기 전에 판매자에게 확인해 주세요.`,
      };
    }
    case "unknownDog":
      return {
        badge: "모름",
        title: `${dog.name} 알레르기를 알려 주세요`,
        body: "어떤 원료를 피해야 하는지 몰라서 판정하지 않았어요.\n알레르기가 없으면 ‘없어요’를 골라 주세요.",
      };
    case "noAllergy":
      return {
        badge: "알레르기 없음",
        title: "피해야 할 원료가 없어요",
        body: "프로필에 알레르기가 ‘없어요’로 되어 있어요.\n알레르기가 생기면 바꿔 주세요.",
      };
  }
}

export const tableNotes: Record<Verdict["status"], string> = {
  safe: "닭고기, 치킨, chicken처럼 다르게 적힌 이름도 같은 원료로 찾아요.",
  has: "닭고기, 치킨, chicken처럼 다르게 적힌 이름도 같은 원료로 찾아요.",
  check: "하나라도 확인하지 못한 원료가 있으면 안전하다고 하지 않아요.",
  unknownDog: "알레르기를 넣으면 바로 비교해요.",
  noAllergy: "처음 먹는 간식은 조금씩 주면서 살펴봐 주세요.",
};
