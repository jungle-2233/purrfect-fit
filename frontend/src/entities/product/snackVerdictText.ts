import { withParticle } from "@/lib/particle";
import type { MemberDog } from "@/entities/pet/memberDog";
import type { ProductSnackVerdict, SnackReason } from "./snackVerdict";

type Text = { badge: string; title: string; body: string };

const withSubject = (word: string) => withParticle(word, "이", "가");
const quote = (names: string[]) => names.map((name) => `‘${name.replace(/\d+(\.\d+)?\s*%/g, "").replace(/\s+/g, " ").trim()}’`).join(", ");

/** unknown의 이유마다 보호자가 할 일이 다르다. */
function unknownText(reason: SnackReason, names: string[], dog: MemberDog): Text {
  const allergens = withSubject(dog.allergies.join(", "));
  switch (reason) {
    case "pet_allergy_unknown":
      return {
        badge: "모름",
        title: `${dog.name} 알레르기를 알려 주세요`,
        body: "어떤 원료를 피해야 하는지 몰라서 판정하지 않았어요.\n알레르기가 없으면 ‘없어요’를 골라 주세요.",
      };
    case "no_ingredients":
      return {
        badge: "확인 필요",
        title: "원료를 확인할 수 없어요",
        body: "상품에 원료 이름이 적혀 있지 않아요.\n먹이기 전에 판매자에게 확인해 주세요.",
      };
    case "unlisted_allergy":
      return {
        badge: "확인 필요",
        title: `${allergens} 들었는지 확인할 수 없어요`,
        body: `아직 비교하지 못하는 알레르기 · ${quote(dog.unlistedAllergies)}\n이 알레르기는 보호자가 직접 확인해 주세요.`,
      };
    case "unread_ingredient":
      return {
        badge: "확인 필요",
        title: `${allergens} 들었는지 확인할 수 없어요`,
        body: `확인하지 못한 원료 · ${quote(names)}\n먹이기 전에 판매자에게 확인해 주세요.`,
      };
    case "egg_with_chicken":
      return {
        badge: "확인 필요",
        title: "계란이 들어 있어 확인이 필요해요",
        body: `상품에 적힌 원료 · ${quote(names)}\n닭 알레르기가 있는 아이가 계란을 먹어도 되는지는 판단하지 못해요. 먹이기 전에 수의사에게 물어봐 주세요.`,
      };
  }
}

export function verdictText({ verdict, reason, allergens, ingredients }: ProductSnackVerdict, dog: MemberDog): Text {
  const names = ingredients.filter((row) => row.verdict === verdict).map((row) => row.rawName);
  if (reason) return unknownText(reason, names, dog);
  if (verdict === "has") {
    return {
      badge: "포함",
      title: `${withSubject(dog.name)} 피해야 할 ${withSubject(allergens.join(", "))} 들어 있어요`,
      body: `상품에 적힌 원료 · ${quote(names)}\n${dog.name}에게 먹이지 마세요.`,
    };
  }
  if (dog.allergyStatus === "none") {
    return {
      badge: "알레르기 없음",
      title: "피해야 할 원료가 없어요",
      body: "프로필에 알레르기가 ‘없어요’로 되어 있어요.\n알레르기가 생기면 바꿔 주세요.",
    };
  }
  return {
    badge: "안전 확인",
    title: `${withSubject(dog.name)} 피해야 할 ${withSubject(dog.allergies.join(", "))} 없어요`,
    body: `원료 ${ingredients.length}개를 모두 읽고 확인했어요.\n상품에 적힌 원료만 보고 판정한 결과예요.`,
  };
}

/** 원료 표 아래에 보여 주는 안내 */
export function tableNote(verdict: ProductSnackVerdict | "failed" | null, dog: MemberDog | null): string {
  if (!dog || !verdict) return "아이 알레르기를 넣으면 바로 비교해요.";
  if (verdict === "failed") return "판정을 불러오지 못했어요. 새로고침해 주세요.";
  if (verdict.reason === "pet_allergy_unknown") return "알레르기를 넣으면 바로 비교해요.";
  if (verdict.reason) return "하나라도 확인하지 못한 것이 있으면 안전하다고 하지 않아요.";
  if (dog.allergyStatus === "none") return "처음 먹는 간식은 조금씩 주면서 살펴봐 주세요.";
  return "닭고기, 치킨, chicken처럼 다르게 적힌 이름도 같은 원료로 찾아요.";
}
