"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import { triggerAiExtract } from "../api";
import type { SellerNoticeGroup } from "../categories";
import {
  applyCellValueToSizes,
  buildSimulatedSpecCells,
  hydrateProductDetail,
  parseOptionalMeasure,
} from "../productFormHelpers";
import type {
  SellerMeasureBasis,
  SellerProductDetail,
  SellerSpecCellStatus,
} from "../types";

export function useProductSpecActions(params: {
  detail: SellerProductDetail;
  noticeGroup: SellerNoticeGroup;
  setDetail: Dispatch<SetStateAction<SellerProductDetail>>;
  setExtracting: Dispatch<SetStateAction<boolean>>;
  setActionError: Dispatch<SetStateAction<string | null>>;
  setStatusMessage: Dispatch<SetStateAction<string | null>>;
  clearErrorKey: (key: string) => void;
}) {
  const {
    detail,
    noticeGroup,
    setDetail,
    setExtracting,
    setActionError,
    setStatusMessage,
    clearErrorKey,
  } = params;

  const runAiExtract = useCallback(async () => {
    setActionError(null);
    setStatusMessage(null);

    if (!detail.productId) {
      if (noticeGroup === "clothes" && detail.sizes.length === 0) {
        setActionError("AI 스펙 추출을 미리 보려면 먼저 최소 1개 이상의 사이즈 행을 추가해 주세요.");
        return;
      }
      const simulated = buildSimulatedSpecCells(detail);
      setDetail((prev) => ({
        ...prev,
        aiExtractStatus: simulated.some((cell) => cell.cellStatus.startsWith("pending"))
          ? "needs_review"
          : "verified",
        specCells: simulated,
      }));
      setStatusMessage("새 상품 초안에서 AI 스펙 추출 미리보기를 생성했어요. 예외 셀을 검수해 주세요.");
      return;
    }

    setExtracting(true);
    try {
      const updated = await triggerAiExtract(detail.productId);
      setDetail(hydrateProductDetail(updated));
      setStatusMessage("AI 스펙 추출 결과를 불러왔어요. 확인이 필요한 셀을 검수해 주세요.");
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "AI 스펙 추출에 실패했어요.");
    } finally {
      setExtracting(false);
    }
  }, [detail, noticeGroup, setActionError, setDetail, setExtracting, setStatusMessage]);

  const updateSpecCellDraft = useCallback(
    (cellId: string, patch: { confirmedValue?: string | null; measureBasis?: SellerMeasureBasis }) => {
      setDetail((prev) => ({
        ...prev,
        specCells: prev.specCells.map((cell) => (cell.cellId === cellId ? { ...cell, ...patch } : cell)),
      }));
    },
    [setDetail],
  );

  const resolveSpecCell = useCallback(
    (
      cellId: string,
      resolution: {
        status: Extract<SellerSpecCellStatus, "approved" | "missing_fixed" | "rejected">;
        confirmedValue?: string | null;
        measureBasis?: SellerMeasureBasis;
      },
    ) => {
      setDetail((prev) => {
        const target = prev.specCells.find((cell) => cell.cellId === cellId);
        if (!target) return prev;

        const nextBasis = resolution.measureBasis ?? target.measureBasis;
        const nextValue =
          resolution.status === "missing_fixed"
            ? null
            : (resolution.confirmedValue ?? target.confirmedValue ?? target.extractedValue);
        const parsedNumeric = nextValue !== null ? parseOptionalMeasure(nextValue) : null;

        const nextSizes =
          resolution.status === "approved" && parsedNumeric !== null
            ? applyCellValueToSizes(prev.sizes, target.sizeLabel, target.measureKey, parsedNumeric)
            : resolution.status === "missing_fixed"
              ? applyCellValueToSizes(prev.sizes, target.sizeLabel, target.measureKey, null)
              : prev.sizes;

        return {
          ...prev,
          sizes: nextSizes,
          specCells: prev.specCells.map((cell) =>
            cell.cellId === cellId
              ? {
                  ...cell,
                  cellStatus: resolution.status,
                  confirmedValue: nextValue,
                  measureBasis: nextBasis,
                  isPublishedSynced: false,
                }
              : cell,
          ),
        };
      });
      clearErrorKey("specCells");
      setStatusMessage("셀 검수 상태를 임시 반영했어요. 하단 버튼으로 저장 또는 공식 스펙 반영을 완료해 주세요.");
    },
    [clearErrorKey, setDetail, setStatusMessage],
  );

  return { runAiExtract, updateSpecCellDraft, resolveSpecCell };
}
