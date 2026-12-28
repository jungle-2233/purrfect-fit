"use client";

import { useMemo, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { fetchClosetProducts, fetchRecommendations, parseUtterance } from "../api";
import { RECOMMENDATION_SCENARIOS } from "../fixtures/scenarios";
import { pickHomeProducts } from "../homeProducts";
import { buildProposalsFromChanges, mergeActiveConditions } from "../proposalHelpers";
import type { WorkspaceSnapshot } from "../savedWorkspace";
import type {
  IntentKind,
  ProposalScope,
  ScenarioId,
  ViewArrival,
  WorkspaceView,
} from "../types";

export interface ConversationNotice {
  intent: IntentKind;
  userText: string;
  replyMessage: string;
  followUpQuestion?: string;
}

const INITIAL_PREVIOUS_RECOMMENDED = [
  "9c9818a0-7221-4d4d-ae3a-21221d5ce66b",
  "a0b5c680-d5bd-4dda-aabe-c6992958610e",
  "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce",
];

const FIRST_VISIT: WorkspaceSnapshot = {
  scenarioId: "home",
  isClosetOpen: false,
  categoryTab: "all",
  closetCategoryTab: "all",
  activeConditions: [],
  pinnedIds: [],
  previousRecommendedIds: INITIAL_PREVIOUS_RECOMMENDED,
  dismissedMismatchIds: [],
  proposals: [],
  lastNotice: null,
  inputText: "",
  selectedScope: "profile_save",
};

/** start를 주면 그 상태에서 시작한다. 다른 화면에 갔다가 돌아왔을 때 쓴다. */
export function useRecommendationWorkspace(start: WorkspaceSnapshot = FIRST_VISIT) {
  const { activePet, updatePetProfile } = useMockSession();

  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const preferences = dog?.preferences;

  const [scenarioId, setScenarioId] = useState(start.scenarioId);
  const [isClosetOpen, setIsClosetOpen] = useState(start.isClosetOpen);
  const [arrival, setArrival] = useState<ViewArrival>("slide");
  const [categoryTab, setCategoryTab] = useState(start.categoryTab);
  const [closetCategoryTab, setClosetCategoryTab] = useState(start.closetCategoryTab);
  const [activeConditions, setActiveConditions] = useState(start.activeConditions);
  const [pinnedIds, setPinnedIds] = useState(start.pinnedIds);
  const [previousRecommendedIds, setPreviousRecommendedIds] = useState(
    start.previousRecommendedIds,
  );
  const [dismissedMismatchIds, setDismissedMismatchIds] = useState(start.dismissedMismatchIds);
  const [proposals, setProposals] = useState(start.proposals);
  const [lastNotice, setLastNotice] = useState(start.lastNotice);
  const [inputText, setInputText] = useState(start.inputText);
  const [selectedScope, setSelectedScope] = useState(start.selectedScope);

  const evaluation = useMemo(
    () =>
      fetchRecommendations({
        pet: activePet && preferences ? {
          ...activePet,
          preferences: Array.from(new Set([...activePet.preferences, ...preferences.like])),
          dislikes: preferences.dislike,
        } : activePet,
        activeConditions,
        categoryTab,
        pinnedIds,
        previousRecommendedIds,
        dismissedMismatchIds,
        scenarioId,
      }),
    [activePet, preferences, activeConditions, categoryTab, pinnedIds, previousRecommendedIds, dismissedMismatchIds, scenarioId],
  );

  const snapshotPrev = () => {
    setPreviousRecommendedIds(evaluation.recommended.map((item) => item.product.productId));
    setDismissedMismatchIds([]);
  };

  const applyPref = (petId: string, value: string) =>
    updatePetProfile(petId, (pet) => ({
      ...pet,
      preferences: Array.from(new Set([...pet.preferences, value])),
    }));

  const handleSelectScenario = (nextId: ScenarioId) => {
    const def = RECOMMENDATION_SCENARIOS.find((item) => item.id === nextId);
    if (!def) return;
    setIsClosetOpen(false);
    setArrival("slide");
    setScenarioId(nextId);
    setCategoryTab("all");
    setActiveConditions(def.initialConditions);
    setProposals([]);
    setDismissedMismatchIds([]);
    setLastNotice(
      nextId === "home"
        ? null
        : {
            intent: nextId === "ai_failure" ? "ai_failure" : "search",
            userText: `시나리오 전환: ${def.label}`,
            replyMessage: def.description,
          },
    );
  };

  const handleShowHome = () => handleSelectScenario("home");

  // 옷장은 보던 화면 위에 잠깐 여는 것이라, 조건·제안·대화·종류 탭은 건드리지 않는다.
  const toggleCloset = (isOpen: boolean) => {
    setIsClosetOpen(isOpen);
    setArrival("slide");
  };
  const handleOpenCloset = () => toggleCloset(true);
  const handleCloseCloset = () => toggleCloset(false);

  const applyMessage = (text: string) => {
    setIsClosetOpen(false);
    setArrival("unfold");
    const parsed = parseUtterance(text, scenarioId === "ai_failure");
    if (scenarioId === "home") setScenarioId("default");
    setLastNotice({
      intent: parsed.intent,
      userText: text,
      replyMessage: parsed.replyMessage,
      followUpQuestion: parsed.followUpQuestion,
    });
    if (parsed.intent === "question_or_hypothetical" || parsed.intent === "ai_failure") return;

    if (parsed.extractedConditions.length > 0) {
      snapshotPrev();
      setActiveConditions((prev) => mergeActiveConditions(prev, parsed.extractedConditions));
    }
    if (parsed.proposedChanges.length > 0) {
      const created = buildProposalsFromChanges({
        changes: parsed.proposedChanges,
        selectedScope,
        activePet,
        onApplyPreferenceToProfile: applyPref,
      });
      setProposals((prev) => [
        ...created,
        ...prev.filter((item) => !created.some((next) => next.id === item.id)),
      ]);
    }
  };

  const handleSendMessage = (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text) return;
    setInputText("");
    applyMessage(text);
  };

  const handleConfirmProposal = (proposalId: string, scope: ProposalScope) => {
    const target = proposals.find((item) => item.id === proposalId);
    if (!target) return;
    snapshotPrev();
    if (target.kind === "exclude_ingredient") {
      setActiveConditions((prev) =>
        mergeActiveConditions(prev, [
          {
            id: `cond-exclude-${target.value}`,
            kind: "exclude_ingredient",
            priority: "required",
            label: `제외(필수): ${target.value}`,
            value: target.value,
            sourceQuote: target.sourceQuote,
          },
        ]),
      );
      if (scope === "profile_save" && activePet) {
        updatePetProfile(activePet.petId, (pet) => ({
          ...pet,
          confirmedAllergens: Array.from(new Set([...pet.confirmedAllergens, target.value])),
        }));
      }
    } else if (scope === "profile_save" && activePet && target.kind === "like_trait") {
      applyPref(activePet.petId, target.value);
    }
    setProposals((prev) =>
      prev.map((item) => (item.id === proposalId ? { ...item, scope, status: "applied" } : item)),
    );
  };

  const handleUndoOrRejectProposal = (proposalId: string) => {
    const target = proposals.find((item) => item.id === proposalId);
    if (!target) return;
    if (target.status === "applied" && activePet) {
      if (
        target.kind === "exclude_ingredient" &&
        !target.beforePetSnapshot?.confirmedAllergens.includes(target.value)
      ) {
        updatePetProfile(activePet.petId, (pet) => ({
          ...pet,
          confirmedAllergens: pet.confirmedAllergens.filter((item) => item !== target.value),
        }));
      } else if (
        target.kind === "like_trait" &&
        !target.beforePetSnapshot?.preferences.includes(target.value)
      ) {
        updatePetProfile(activePet.petId, (pet) => ({
          ...pet,
          preferences: pet.preferences.filter((item) => item !== target.value),
        }));
      }
    }
    setActiveConditions((prev) =>
      prev.filter((cond) => !(cond.kind === target.kind && cond.value === target.value)),
    );
    setProposals((prev) =>
      prev.map((item) => (item.id === proposalId ? { ...item, status: "cancelled" } : item)),
    );
  };

  const handleRemoveCondition = (conditionId: string) => {
    snapshotPrev();
    setActiveConditions((prev) => prev.filter((item) => item.id !== conditionId));
  };

  const handleTogglePin = (productId: string) => {
    setPinnedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const handleDismissMismatch = (productId: string) => {
    setDismissedMismatchIds((prev) => (prev.includes(productId) ? prev : [...prev, productId]));
  };

  const recommendView: WorkspaceView = scenarioId === "home" ? "recommend" : "results";
  const view: WorkspaceView = isClosetOpen ? "closet" : recommendView;

  const snapshot: WorkspaceSnapshot = {
    scenarioId,
    isClosetOpen,
    categoryTab,
    closetCategoryTab,
    activeConditions,
    pinnedIds,
    previousRecommendedIds,
    dismissedMismatchIds,
    proposals,
    lastNotice,
    inputText,
    selectedScope,
  };

  const defaultTab = activeConditions.length === 0 ? categoryTab : undefined;
  return {
    snapshot,
    activePet,
    scenarioId,
    view,
    arrival,
    homeProducts: isClosetOpen
      ? fetchClosetProducts(closetCategoryTab)
      : pickHomeProducts(evaluation, defaultTab),
    handleShowHome,
    handleOpenCloset,
    handleCloseCloset,
    categoryTab: isClosetOpen ? closetCategoryTab : categoryTab,
    setCategoryTab: isClosetOpen ? setClosetCategoryTab : setCategoryTab,
    activeConditions,
    evaluation,
    proposals,
    lastNotice,
    inputText,
    setInputText,
    selectedScope,
    setSelectedScope,
    handleSelectScenario,
    handleSendMessage,
    handleConfirmProposal,
    handleUndoOrRejectProposal,
    handleRemoveCondition,
    handleTogglePin,
    handleDismissMismatch,
  };
}
