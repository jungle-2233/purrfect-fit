import { DEFAULT_INGREDIENTS, SIZE_TIERS, resolveSizeTierIndexForKg } from "./onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft } from "./types";

export function applySizeTier(draft: OnboardingDraft, index: number): OnboardingDraft {
  return {
    ...draft,
    sizeTierIdx: index,
    exactKg: null,
    sliderDisplayKg: SIZE_TIERS[index].defaultSliderKg,
  };
}

export function applyExactKg(draft: OnboardingDraft, kg: number): OnboardingDraft {
  return {
    ...draft,
    sliderDisplayKg: kg,
    exactKg: kg,
    sizeTierIdx: resolveSizeTierIndexForKg(kg),
  };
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
