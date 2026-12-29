import { imagesOf } from "@/entities/pet/images";
import type { DogProfile } from "@/entities/pet/types";
import { DEFAULT_INGREDIENTS, SIZE_TIERS, fillSavedPhotos, resolveSizeTierIndexForKg } from "./onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft } from "./types";

/** 저장된 프로필로 아직 답하지 않은 칸만 채운다. 그 사이 보호자가 적은 것은 건드리지 않는다. */
export function fillSavedProfile(draft: OnboardingDraft, saved: DogProfile | null): OnboardingDraft {
  if (!saved) return fillSavedPhotos(draft, []);
  let next = fillSavedPhotos(draft, imagesOf(saved));
  if (!next.name.trim()) next = { ...next, name: saved.name };
  if (!next.breed) next = { ...next, breed: saved.breed ?? "" };
  if (!next.weightText && next.sizeTierIdx === null && saved.weightKg !== null) {
    next = applyWeightText(next, String(saved.weightKg));
  }
  if (next.allergyChoice === "idle" && saved.allergyStatus === "none") next = applyAllergyChoice(next, "none");
  if (next.allergyChoice === "idle" && saved.allergyStatus === "has") {
    const names = saved.allergies.map(({ name }) => name);
    next = names.reduce(applyAddCustomIngredient, { ...next, shownAllergies: names });
  }
  return next;
}

/** 구간은 슬라이더를 가까운 곳으로 옮겨 줄 뿐이다. 그 구간이 아닌 몸무게는 비워 다시 적게 한다. */
export function applySizeTier(draft: OnboardingDraft, index: number): OnboardingDraft {
  if (draft.weightText && draft.sizeTierIdx === index) return draft;
  return {
    ...draft,
    sizeTierIdx: index,
    weightText: "",
    sliderDisplayKg: SIZE_TIERS[index].defaultSliderKg,
  };
}

export function applyWeightText(draft: OnboardingDraft, weightText: string): OnboardingDraft {
  const kg = Number(weightText);
  if (!(kg > 0)) return { ...draft, weightText };
  return { ...draft, weightText, sliderDisplayKg: kg, sizeTierIdx: resolveSizeTierIndexForKg(kg) };
}

export function applyToggleIngredient(draft: OnboardingDraft, ingredient: string): OnboardingDraft {
  const exists = draft.selectedAllergies.includes(ingredient);
  const nextSelected = exists
    ? draft.selectedAllergies.filter((item) => item !== ingredient)
    : [...draft.selectedAllergies, ingredient];
  const hasAny = nextSelected.length > 0 || draft.customAllergies.length > 0;

  return {
    ...draft,
    selectedAllergies: nextSelected,
    allergyChoice: hasAny ? "picked" : "idle",
  };
}

export function applyAddCustomIngredient(draft: OnboardingDraft, ingredient: string): OnboardingDraft {
  const isDefault = (DEFAULT_INGREDIENTS as readonly string[]).includes(ingredient);
  if (isDefault) {
    const nextSelected = draft.selectedAllergies.includes(ingredient)
      ? draft.selectedAllergies
      : [...draft.selectedAllergies, ingredient];
    return { ...draft, selectedAllergies: nextSelected, allergyChoice: "picked" };
  }

  const nextCustom = draft.customAllergies.includes(ingredient)
    ? draft.customAllergies
    : [...draft.customAllergies, ingredient];
  return { ...draft, customAllergies: nextCustom, allergyChoice: "picked" };
}

export function applyRemoveCustomIngredient(draft: OnboardingDraft, ingredient: string): OnboardingDraft {
  const nextCustom = draft.customAllergies.filter((item) => item !== ingredient);
  const hasAny = draft.selectedAllergies.length > 0 || nextCustom.length > 0;

  return {
    ...draft,
    customAllergies: nextCustom,
    allergyChoice: hasAny ? "picked" : "idle",
  };
}

export function applyAllergyChoice(
  draft: OnboardingDraft,
  choice: OnboardingAllergyChoice,
): OnboardingDraft {
  const clearsList = choice === "none" || choice === "unknown";
  return {
    ...draft,
    selectedAllergies: clearsList ? [] : draft.selectedAllergies,
    customAllergies: clearsList ? [] : draft.customAllergies,
    allergyChoice: choice,
  };
}
