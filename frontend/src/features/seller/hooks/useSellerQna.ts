"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchSellerDashboard, fetchSellerQna, resolveSellerQna } from "../api";
import { formatFieldLabel } from "../formatters";
import type {
  IngredientConfirmStatus,
  ResolveSellerQnaPayload,
  SellerDashboardBadges,
  SellerQnaActionType,
  SellerQnaCluster,
  SellerQnaData,
  SellerQnaInquiryType,
} from "../types";

export interface QnaClusterDraft {
  resolvedValue: string;
  ingredientConfirmStatus: "confirmed_included" | "confirmed_excluded" | "unconfirmed" | "";
  measureBasis: "single_x2" | "circumference" | "";
  answerText: string;
}

export function getQnaActionType(inquiryType: SellerQnaInquiryType): SellerQnaActionType {
  switch (inquiryType) {
    case "size_missing":
      return "set_size";
    case "ingredient_source":
      return "set_ingredient";
    case "measure_basis":
      return "set_measure_basis";
    case "general":
      return "reply_only";
  }
}

export function formatMissingFieldLabel(
  targetField: string | null,
  sizeLabel: string | null,
): string {
  const baseLabel = formatFieldLabel(targetField);
  return sizeLabel ? `${sizeLabel} · ${baseLabel}` : baseLabel;
}

function toDraftIngredientStatus(
  status: IngredientConfirmStatus,
): QnaClusterDraft["ingredientConfirmStatus"] {
  if (status === "confirmed_included" || status === "confirmed_excluded") {
    return status;
  }
  return "";
}

function createInitialDraft(cluster: SellerQnaCluster): QnaClusterDraft {
  return {
    resolvedValue: "",
    ingredientConfirmStatus: toDraftIngredientStatus(cluster.ingredientConfirmStatus),
    measureBasis: "",
    answerText: "",
  };
}

function buildQnaPayload(
  cluster: SellerQnaCluster,
  draft: QnaClusterDraft,
): { payload?: ResolveSellerQnaPayload; error?: string } {
  const actionType = getQnaActionType(cluster.inquiryType);
  const fieldLabel = formatMissingFieldLabel(cluster.targetField, cluster.sizeLabel);
  const trimmedAnswer = draft.answerText.trim();

  if (actionType === "set_size") {
    const trimmedValue = draft.resolvedValue.trim();
    if (!trimmedValue) return { error: `${fieldLabel} 값을 입력해 주세요.` };
    return {
      payload: {
        actionType,
        resolvedValue: trimmedValue,
        ...(trimmedAnswer ? { answerText: trimmedAnswer } : {}),
      },
    };
  }

  if (actionType === "set_ingredient") {
    if (!draft.ingredientConfirmStatus) return { error: "원료 포함 여부를 선택해 주세요." };
    return {
      payload: {
        actionType,
        ingredientConfirmStatus: draft.ingredientConfirmStatus,
        ...(trimmedAnswer ? { answerText: trimmedAnswer } : {}),
      },
    };
  }

  if (actionType === "set_measure_basis") {
    if (!draft.measureBasis) return { error: "치수 측정 기준을 선택해 주세요." };
    return {
      payload: {
        actionType,
        measureBasis: draft.measureBasis,
        ...(trimmedAnswer ? { answerText: trimmedAnswer } : {}),
      },
    };
  }

  if (!trimmedAnswer) return { error: "고객에게 전달할 답변 내용을 입력해 주세요." };
  return { payload: { actionType: "reply_only", answerText: trimmedAnswer } };
}

function useQnaInitialLoad(reloadKey: number) {
  const [data, setData] = useState<SellerQnaData | null>(null);
  const [storeName, setStoreName] = useState<string>("");
  const [badges, setBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([fetchSellerQna(), fetchSellerDashboard().catch(() => null)])
      .then(([qnaData, dashboard]) => {
        if (!active) return;
        setData(qnaData);
        if (dashboard) {
          setStoreName(dashboard.store.storeName);
          setBadges(dashboard.badges);
        } else {
          setBadges((prev) => ({ ...prev, pendingQna: qnaData.summary.pendingSellerCount }));
        }
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "상품 Q&A 데이터를 불러오지 못했어요.");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  return { data, setData, storeName, badges, setBadges, loading, setLoading, error, setError };
}

export function useSellerQna() {
  const [reloadKey, setReloadKey] = useState(0);
  const { data, setData, storeName, badges, setBadges, loading, setLoading, error, setError } =
    useQnaInitialLoad(reloadKey);
  const [drafts, setDrafts] = useState<Record<string, QnaClusterDraft>>({});
  const [clusterErrors, setClusterErrors] = useState<Record<string, string>>({});
  const [submittingClusterKey, setSubmittingClusterKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((prev) => prev + 1);
  }, [setError, setLoading]);

  const getDraft = useCallback(
    (cluster: SellerQnaCluster): QnaClusterDraft =>
      drafts[cluster.clusterKey] ?? createInitialDraft(cluster),
    [drafts],
  );

  const updateDraft = useCallback(
    (cluster: SellerQnaCluster, patch: Partial<QnaClusterDraft>) => {
      setDrafts((prev) => {
        const current = prev[cluster.clusterKey] ?? createInitialDraft(cluster);
        return { ...prev, [cluster.clusterKey]: { ...current, ...patch } };
      });
      setClusterErrors((prev) => {
        if (!prev[cluster.clusterKey]) return prev;
        const next = { ...prev };
        delete next[cluster.clusterKey];
        return next;
      });
    },
    [],
  );

  const submitCluster = useCallback(
    async (cluster: SellerQnaCluster) => {
      const draft = drafts[cluster.clusterKey] ?? createInitialDraft(cluster);
      const { payload, error: validationError } = buildQnaPayload(cluster, draft);

      if (!payload || validationError) {
        setClusterErrors((prev) => ({
          ...prev,
          [cluster.clusterKey]: validationError ?? "입력값을 확인해 주세요.",
        }));
        return;
      }

      setSubmittingClusterKey(cluster.clusterKey);
      setClusterErrors((prev) => {
        const next = { ...prev };
        delete next[cluster.clusterKey];
        return next;
      });

      try {
        const result = await resolveSellerQna(cluster.representativeInquiryId, payload);
        setData(result.qna);
        setBadges((prev) => ({ ...prev, pendingQna: result.qna.summary.pendingSellerCount }));
        setStatusMessage(
          `동일 문의 ${result.resolvedCount}건 일괄 답변 완료 · 대기 중이던 보호자 ${result.affectedWaitingPets}명의 맞춤 판정을 반영했어요.`,
        );
      } catch (err: unknown) {
        setClusterErrors((prev) => ({
          ...prev,
          [cluster.clusterKey]: err instanceof Error ? err.message : "답변 처리 중 오류가 발생했어요.",
        }));
      } finally {
        setSubmittingClusterKey(null);
      }
    },
    [drafts, setBadges, setData],
  );

  return {
    data,
    storeName,
    badges,
    loading,
    error,
    statusMessage,
    submittingClusterKey,
    clusterErrors,
    getDraft,
    updateDraft,
    submitCluster,
    retry,
  };
}
