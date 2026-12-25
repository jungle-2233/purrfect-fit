import type { MockPetProfile } from "@/entities/pet/types";
import type {
  ActiveCondition,
  ParsedUtteranceResult,
  ProfileProposal,
  ProposalScope,
} from "./types";

export function clonePetSnapshot(pet: MockPetProfile | null): MockPetProfile | null {
  if (!pet) {
    return null;
  }

  return {
    ...pet,
    confirmedAllergens: [...pet.confirmedAllergens],
    preferences: [...pet.preferences],
    missingMeasurements: [...pet.missingMeasurements],
  };
}

export function mergeActiveConditions(
  prev: ActiveCondition[],
  incoming: ActiveCondition[],
): ActiveCondition[] {
  const next = [...prev];
  for (const cond of incoming) {
    const existingIndex = next.findIndex(
      (item) =>
        item.kind === cond.kind &&
        (cond.kind === "budget" || cond.kind === "category"),
    );
    if (existingIndex >= 0) {
      next[existingIndex] = cond;
    } else if (!next.some((item) => item.id === cond.id)) {
      next.push(cond);
    }
  }
  return next;
}

export function buildProposalsFromChanges(params: {
  changes: ParsedUtteranceResult["proposedChanges"];
  selectedScope: ProposalScope;
  activePet: MockPetProfile | null;
  onApplyPreferenceToProfile: (petId: string, value: string) => void;
}): ProfileProposal[] {
  const { changes, selectedScope, activePet, onApplyPreferenceToProfile } = params;
  const created: ProfileProposal[] = [];

  for (const change of changes) {
    const id = `prop-${change.kind}-${change.value}`;
    const snapshot = clonePetSnapshot(activePet);

    // 안전 조건(알레르기 등)은 보호자 확인 클릭 전 절대 프로필에 저장하지 않음.
    if (change.risk === "safety") {
      created.push({
        id,
        risk: "safety",
        scope: selectedScope,
        status: "pending_confirm",
        kind: change.kind,
        label: change.label,
        value: change.value,
        sourceQuote: change.sourceQuote,
        beforePetSnapshot: snapshot,
      });
      continue;
    }

    // 비선호(dislike_fit)는 MockPetProfile.preferences("선호: ...")에 섞어 저장하지 않는다.
    if (selectedScope === "profile_save" && activePet && change.kind === "like_trait") {
      onApplyPreferenceToProfile(activePet.petId, change.value);
    }

    created.push({
      id,
      risk: "preference",
      scope: activePet ? selectedScope : "session_only",
      status: "applied",
      kind: change.kind,
      label: change.label,
      value: change.value,
      sourceQuote: change.sourceQuote,
      beforePetSnapshot: snapshot,
    });
  }

  return created;
}
