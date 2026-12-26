"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { decideSellerInspection, fetchSellerDashboard, fetchSellerInspections } from "../api";
import { formatFieldLabel } from "../formatters";
import type {
  DecideSellerInspectionPayload,
  SellerDashboardBadges,
  SellerInspectionDecision,
  SellerInspectionItem,
  SellerInspectionKind,
} from "../types";

export interface InspectionDraft {
  modifiedValue: string;
  decisionNote: string;
}

const DECISION_LABELS: Record<SellerInspectionDecision, string> = {
  approved: "승인(반영)",
  modified: "수정 후 반영",
  rejected: "반려(유지)",
};

function createInitialDraft(item: SellerInspectionItem): InspectionDraft {
  return { modifiedValue: item.proposedValue ?? "", decisionNote: "" };
}

function buildDecisionPayload(
  draft: InspectionDraft,
  decision: SellerInspectionDecision,
): { payload?: DecideSellerInspectionPayload; error?: string } {
  const trimmedModified = draft.modifiedValue.trim();
  const trimmedNote = draft.decisionNote.trim();

  if (decision === "modified" && !trimmedModified) {
    return { error: "수정 후 반영할 값을 입력해 주세요." };
  }

  return {
    payload: {
      decision,
      ...(decision === "modified" ? { modifiedValue: trimmedModified } : {}),
      ...(trimmedNote ? { decisionNote: trimmedNote } : {}),
    },
  };
}

function useInspectionsLoader(reloadKey: number) {
  const [items, setItems] = useState<SellerInspectionItem[]>([]);
  const [storeName, setStoreName] = useState("");
  const [badges, setBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([fetchSellerInspections(), fetchSellerDashboard().catch(() => null)])
      .then(([inspections, dashboard]) => {
        if (!active) return;
        setItems(inspections.items);
        if (dashboard) {
          setStoreName(dashboard.store.storeName);
          setBadges(dashboard.badges);
        } else {
          setBadges((prev) => ({
            ...prev,
            pendingInspections: inspections.pendingCount,
            fitCorrections: inspections.fitCorrectionCount,
          }));
        }
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "검수 대기 목록을 불러오지 못했어요.");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  return { items, setItems, storeName, badges, setBadges, loading, setLoading, error, setError };
}

export function useSellerInspections() {
  const searchParams = useSearchParams();
  const urlTab: SellerInspectionKind =
    searchParams.get("tab") === "fit" ? "fit_correction" : "ai_extract";
  const [manualTab, setManualTab] = useState<{
    forUrl: SellerInspectionKind;
    tab: SellerInspectionKind;
  } | null>(null);
  const activeTab = manualTab && manualTab.forUrl === urlTab ? manualTab.tab : urlTab;
  const setTab = useCallback(
    (nextTab: SellerInspectionKind) => setManualTab({ forUrl: urlTab, tab: nextTab }),
    [urlTab],
  );

  const [reloadKey, setReloadKey] = useState(0);
  const { items, setItems, storeName, badges, setBadges, loading, setLoading, error, setError } =
    useInspectionsLoader(reloadKey);
  const [drafts, setDrafts] = useState<Record<string, InspectionDraft>>({});
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((prev) => prev + 1);
  }, [setError, setLoading]);

  const getDraft = useCallback(
    (item: SellerInspectionItem): InspectionDraft =>
      drafts[item.inspectionId] ?? createInitialDraft(item),
    [drafts],
  );

  const updateDraft = useCallback(
    (item: SellerInspectionItem, patch: Partial<InspectionDraft>) => {
      setDrafts((prev) => {
        const current = prev[item.inspectionId] ?? createInitialDraft(item);
        return { ...prev, [item.inspectionId]: { ...current, ...patch } };
      });
      setItemErrors((prev) => {
        if (!prev[item.inspectionId]) return prev;
        const next = { ...prev };
        delete next[item.inspectionId];
        return next;
      });
    },
    [],
  );

  const decideItem = useCallback(
    async (item: SellerInspectionItem, decision: SellerInspectionDecision) => {
      const draft = drafts[item.inspectionId] ?? createInitialDraft(item);
      const { payload, error: validationError } = buildDecisionPayload(draft, decision);
      if (!payload || validationError) {
        setItemErrors((prev) => ({
          ...prev,
          [item.inspectionId]: validationError ?? "입력값을 확인해 주세요.",
        }));
        return;
      }

      setSubmittingId(item.inspectionId);
      setItemErrors((prev) => {
        const next = { ...prev };
        delete next[item.inspectionId];
        return next;
      });

      try {
        const updated = await decideSellerInspection(item.inspectionId, payload);
        setItems((prev) => {
          const nextItems = prev.map((entry) =>
            entry.inspectionId === item.inspectionId ? updated : entry,
          );
          setBadges((prevBadges) => ({
            ...prevBadges,
            pendingInspections: nextItems.filter(
              (entry) => entry.status === "pending" && entry.inspectionType === "ai_extract",
            ).length,
            fitCorrections: nextItems.filter(
              (entry) => entry.status === "pending" && entry.inspectionType === "fit_correction",
            ).length,
          }));
          return nextItems;
        });

        const label = formatFieldLabel(item.targetField);
        const targetDesc = item.sizeLabel
          ? `${item.productName} · ${item.sizeLabel} (${label})`
          : `${item.productName} (${label})`;
        setStatusMessage(`${targetDesc} 항목을 '${DECISION_LABELS[decision]}' 처리했어요.`);
      } catch (err: unknown) {
        setItemErrors((prev) => ({
          ...prev,
          [item.inspectionId]: err instanceof Error ? err.message : "검수 결정을 저장하지 못했어요.",
        }));
      } finally {
        setSubmittingId(null);
      }
    },
    [drafts, setBadges, setItems],
  );

  const counts = useMemo(
    () => ({
      aiExtractPending: items.filter(
        (item) => item.inspectionType === "ai_extract" && item.status === "pending",
      ).length,
      fitCorrectionPending: items.filter(
        (item) => item.inspectionType === "fit_correction" && item.status === "pending",
      ).length,
    }),
    [items],
  );

  const pendingItems = useMemo(
    () => items.filter((item) => item.inspectionType === activeTab && item.status === "pending"),
    [items, activeTab],
  );
  const resolvedItems = useMemo(
    () => items.filter((item) => item.inspectionType === activeTab && item.status !== "pending"),
    [items, activeTab],
  );

  return {
    activeTab,
    setTab,
    storeName,
    badges,
    loading,
    error,
    counts,
    pendingItems,
    resolvedItems,
    submittingId,
    itemErrors,
    statusMessage,
    getDraft,
    updateDraft,
    decideItem,
    retry,
  };
}
