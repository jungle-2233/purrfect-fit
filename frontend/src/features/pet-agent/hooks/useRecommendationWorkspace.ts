"use client";

import { useMemo, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { fetchClosetProducts, fetchRecommendations, parseUtterance } from "../api";
import { RECOMMENDATION_SCENARIOS } from "../fixtures/scenarios";
import { pickHomeProducts } from "../homeProducts";
import { buildProposalsFromChanges, mergeActiveConditions } from "../proposalHelpers";
import type {
  ActiveCondition,
  IntentKind,
  ProductCategory,
  ProfileProposal,
  ProposalScope,
  ScenarioId,
} from "../types";
import { useClosetDoor } from "./useClosetDoor";

export interface ConversationNotice {
  intent: IntentKind;
  userText: string;
  replyMessage: string;
  followUpQuestion?: string;
}

/** 오른쪽 화면을 통째로 바꾸는 동작. 옷장이 열리거나 닫히면 문 뒤에서 바꾼다. */
type ViewAction =
  | { type: "closet" }
  | { type: "scenario"; id: ScenarioId }
  | { type: "message"; text: string };

const INITIAL_PREVIOUS_RECOMMENDED = [
  "prod-padding-b",
  "prod-thereal-salmon",
  "prod-fleece-allinone",
  "prod-drnuto-salmon",
];

export function useRecommendationWorkspace() {
  const { activePet, updatePetProfile, restorePetSnapshot } = useMockSession();

  const [scenarioId, setScenarioId] = useState<ScenarioId>("home");
  const [isClosetOpen, setIsClosetOpen] = useState(false);
  const [categoryTab, setCategoryTab] = useState<ProductCategory>("all");
  const [activeConditions, setActiveConditions] = useState<ActiveCondition[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [previousRecommendedIds, setPreviousRecommendedIds] = useState<string[]>(
    INITIAL_PREVIOUS_RECOMMENDED,
  );
  const [dismissedMismatchIds, setDismissedMismatchIds] = useState<string[]>([]);
  const [proposals, setProposals] = useState<ProfileProposal[]>([]);
  const [lastNotice, setLastNotice] = useState<ConversationNotice | null>(null);
  const [inputText, setInputText] = useState("");
  const [selectedScope, setSelectedScope] = useState<ProposalScope>("profile_save");

  const evaluation = useMemo(
    () =>
      fetchRecommendations({
        pet: activePet,
        activeConditions,
        categoryTab,
        pinnedIds,
        previousRecommendedIds,
        dismissedMismatchIds,
        scenarioId,
      }),
    [activePet, activeConditions, categoryTab, pinnedIds, previousRecommendedIds, dismissedMismatchIds, scenarioId],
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

  const showScenario = (nextId: ScenarioId) => {
    const def = RECOMMENDATION_SCENARIOS.find((item) => item.id === nextId);
    if (!def) return;
    setIsClosetOpen(false);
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

  const openCloset = () => {
    setIsClosetOpen(true);
    setCategoryTab("all");
  };

  const applyMessage = (text: string) => {
    setIsClosetOpen(false);
    if (isClosetOpen) setCategoryTab("all"); // 옷장에서 고른 종류가 추천 결과를 거르지 않게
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

  const { doorPhase, request, requestOnce } = useClosetDoor<ViewAction>({
    isClosetOpen,
    leadsToCloset: (action) => action.type === "closet",
    apply: (action) => {
      if (action.type === "closet") openCloset();
      else if (action.type === "scenario") showScenario(action.id);
      else applyMessage(action.text);
    },
  });

  const handleToggleCloset = () =>
    requestOnce(isClosetOpen ? { type: "scenario", id: "home" } : { type: "closet" });

  const handleSelectScenario = (id: ScenarioId) => request({ type: "scenario", id });

  const handleSendMessage = (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text) return;
    setInputText("");
    request({ type: "message", text });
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
    } else if (scope === "profile_save" && activePet) {
      applyPref(activePet.petId, target.value);
    }
    setProposals((prev) =>
      prev.map((item) => (item.id === proposalId ? { ...item, scope, status: "applied" } : item)),
    );
  };

  const handleUndoOrRejectProposal = (proposalId: string) => {
    const target = proposals.find((item) => item.id === proposalId);
    if (!target) return;
    if (target.status === "applied" && target.beforePetSnapshot) {
      restorePetSnapshot(target.beforePetSnapshot);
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
    if (scenarioId === "home") setScenarioId("default");
    setPinnedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const handleDismissMismatch = (productId: string) => {
    setDismissedMismatchIds((prev) => (prev.includes(productId) ? prev : [...prev, productId]));
  };

  return {
    activePet,
    scenarioId,
    isHomeMode: scenarioId === "home",
    isClosetOpen,
    doorPhase,
    homeProducts: isClosetOpen ? fetchClosetProducts(categoryTab) : pickHomeProducts(evaluation),
    handleToggleCloset,
    categoryTab,
    setCategoryTab,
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
