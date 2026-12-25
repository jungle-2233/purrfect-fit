import { describeMisfit, labelOf, PARTS, slackOf } from "./fit";
import type { Measures, Verdict } from "./types";

type Text = { badge: string; title: string; body: string };

export function verdictText(
  verdict: Verdict,
  dog: Measures & { name: string },
  formMode: "missing" | "all" | "closed",
): Text {
  if (formMode === "all") {
    return {
      badge: "수정",
      title: "치수를 고쳐 주세요",
      body: "비워 둔 곳은 ‘모름’으로 바뀌어요. 최소 한 곳은 입력해 주세요.",
    };
  }

  const known = PARTS.filter(({ key }) => dog[key] !== null)
    .map(({ key, label }) => `${label} ${dog[key]}`)
    .join(" · ");

  if (verdict.status === "fit") {
    return {
      badge: "추천",
      title: `${verdict.size.name} 사이즈가 ${dog.name}에게 잘 맞아요`,
      body: `${dog.name} 치수(${known}cm)와 옷 치수를 비교했어요.\n가장 중요한 가슴 여유는 ${slackOf(verdict.size, dog, "chestCm")}cm예요.`,
    };
  }
  if (verdict.status === "unfit") {
    return {
      badge: "안 맞음",
      title: `${dog.name}에게 맞는 사이즈가 없어요`,
      body: `가장 가까운 ${describeMisfit(verdict.closest, dog)}.\n그래서 사이즈를 추천하지 않았어요.`,
    };
  }

  const missing = verdict.missing.map(labelOf).join(", ");
  if (verdict.status === "unknownProduct") {
    return {
      badge: "모름",
      title: `${dog.name}에게 맞는지 아직 몰라요`,
      body: `상품에 ${missing} 치수가 빠져 있어서 판정하지 않았어요.\n판매자가 치수를 알려 주면 비교할 수 있어요.`,
    };
  }
  if (formMode === "closed") {
    return {
      badge: "모름",
      title: `${dog.name}에게 맞는지 아직 몰라요`,
      body: `${missing} 치수를 몰라서 판정하지 않았어요.\n재면 언제든 여기에서 넣을 수 있어요.`,
    };
  }
  if (verdict.missing.length > 1) {
    const hint = dog.chestCm === null ? "가슴둘레가 가장 중요해요." : `${known}cm는 알고 있어요.`;
    return { badge: "모름", title: "치수를 알려 주세요", body: `아는 곳만 넣어도 저장돼요.\n${hint}` };
  }
  const how = {
    neckCm: "목은 목줄을 거는 자리를 재요.",
    chestCm: "가슴은 앞다리 바로 뒤, 가장 굵은 곳을 재요.",
    backCm: "등은 목 아래부터 꼬리 시작점까지 재요.",
  };
  const [key] = verdict.missing;
  return {
    badge: "모름",
    title: `${PARTS.find((part) => part.key === key)!.fullLabel}를 알려 주세요`,
    body: `${known}cm는 알고 있어요.\n${how[key]}`,
  };
}
