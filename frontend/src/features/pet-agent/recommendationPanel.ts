import type { ClothingTurnResponse } from "./types";

export function mentionsProduct(message: string, name: string) {
  const normalizedName = name.replace(/\s/g, "");
  return normalizedName.length > 0 && message.replace(/\s/g, "").includes(normalizedName);
}

export function nextPanel(
  previous: ClothingTurnResponse | null,
  answer: ClothingTurnResponse,
): ClothingTurnResponse | null {
  if (answer.status === "evaluated" && answer.result) return answer;
  if (previous?.petId !== answer.petId || previous.sessionId !== answer.sessionId) return null;
  return previous;
}
