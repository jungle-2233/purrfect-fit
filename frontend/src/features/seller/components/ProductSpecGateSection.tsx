"use client";

import { AssetImage } from "@/components/AssetImage";
import { Card, ErrorText } from "@/components/Card";
import { MEASURE_KEY_LABELS } from "../productFormHelpers";
import type { SellerMeasureBasis, SellerProductSize, SellerSpecCell, SellerSpecCellStatus } from "../types";
import { SellerStatusBadge } from "./SellerStatusBadge";

interface Props {
  specCells: SellerSpecCell[];
  sizes: SellerProductSize[];
  extracting: boolean;
  publishedSpecVersion: number;
  error?: string;
  onRunAiExtract: () => void;
  onUpdateCellDraft: (
    cellId: string,
    patch: { confirmedValue?: string | null; measureBasis?: SellerMeasureBasis },
  ) => void;
  onResolveCell: (
    cellId: string,
    resolution: {
      status: Extract<SellerSpecCellStatus, "approved" | "missing_fixed" | "rejected">;
      confirmedValue?: string | null;
      measureBasis?: SellerMeasureBasis;
    },
  ) => void;
}

function getCellBadgeProps(status: SellerSpecCellStatus) {
  switch (status) {
    case "verified":
    case "approved":
      return { tone: "safe" as const, label: status === "verified" ? "정상 추출" : "확정 반영" };
    case "pending_anomaly":
      return { tone: "danger" as const, label: "수치 불일치 예외" };
    case "pending_low_confidence":
      return { tone: "warn" as const, label: "누락 · 저신뢰 확인" };
    case "missing_fixed":
      return { tone: "neutral" as const, label: "미기재 유지" };
    case "rejected":
      return { tone: "neutral" as const, label: "반영 제외" };
  }
}

function isExceptionCell(cell: SellerSpecCell): boolean {
  if (
    cell.cellStatus === "missing_fixed" ||
    cell.cellStatus === "approved" ||
    cell.cellStatus === "rejected"
  ) {
    return false;
  }
  return (
    cell.cellStatus === "pending_anomaly" ||
    cell.cellStatus === "pending_low_confidence"
  );
}

export function ProductSpecGateSection({
  specCells,
  extracting,
  error,
  onRunAiExtract,
  onUpdateCellDraft,
  onResolveCell,
}: Props) {
  const exceptionCells = specCells.filter(isExceptionCell);
  const normalCells = specCells.filter((cell) => !isExceptionCell(cell));

  return (
    <div id="sec-ai-gate" className="scroll-mt-20">
      <Card title="4. 사이즈표 자동 불러오기 (선택)">
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-(--sub)">
              상세 이미지의 사이즈표를 불러오면 확인이 필요한 항목만 따로 보여드려요. 승인 전에는 기존 치수가 바뀌지 않아요.
            </p>
            <button
              type="button"
              disabled={extracting}
              onClick={onRunAiExtract}
              className="cursor-pointer rounded-lg border border-(--brand) bg-white px-3.5 py-2 text-xs font-bold text-(--brand) transition hover:bg-(--chip) disabled:cursor-not-allowed disabled:opacity-50"
            >
              {extracting ? "불러오는 중..." : "이미지에서 치수 불러오기"}
            </button>
          </div>

          {specCells.length === 0 ? (
            <p className="rounded-xl bg-(--field) px-4 py-6 text-center text-sm text-(--sub)">
              아직 불러온 치수 정보가 없어요. &lsquo;이미지에서 치수 불러오기&rsquo; 버튼을 눌러 주세요.
            </p>
          ) : (
            <div className="grid gap-4">
              {exceptionCells.length > 0 && (
                <div className="grid gap-3">
                  <h3 className="text-sm font-bold text-(--danger)">예외 확인 필요 ({exceptionCells.length}건)</h3>
                  {exceptionCells.map((cell) => (
                    <ExceptionCellCard key={cell.cellId} cell={cell} onUpdateCellDraft={onUpdateCellDraft} onResolveCell={onResolveCell} />
                  ))}
                </div>
              )}
              {normalCells.length > 0 && (
                <div className="grid gap-2">
                  <h3 className="text-sm font-bold">정상 · 처리 완료 셀 ({normalCells.length}건)</h3>
                  <div className="overflow-x-auto rounded-xl border border-(--line)">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-(--line) bg-(--field) text-(--sub)">
                          <th className="px-3 py-2 font-bold">사이즈</th>
                          <th className="px-3 py-2 font-bold">항목</th>
                          <th className="px-3 py-2 font-bold">추출값 / 확정값</th>
                          <th className="px-3 py-2 font-bold">신뢰도</th>
                          <th className="px-3 py-2 font-bold">상태</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-(--line)">
                        {normalCells.map((cell) => {
                          const badge = getCellBadgeProps(cell.cellStatus);
                          const displayValue = cell.cellStatus === "missing_fixed" ? "미기재 유지" : (cell.confirmedValue ?? cell.extractedValue ?? "미기재");
                          return (
                            <tr key={cell.cellId}>
                              <td className="px-3 py-2 font-bold">{cell.sizeLabel}</td>
                              <td className="px-3 py-2">{MEASURE_KEY_LABELS[cell.measureKey] ?? cell.measureKey}</td>
                              <td className="px-3 py-2 font-bold">{displayValue}</td>
                              <td className="px-3 py-2 text-(--sub)">{cell.confidence !== null ? `${Math.round(cell.confidence * 100)}%` : "-"}</td>
                              <td className="px-3 py-2"><SellerStatusBadge tone={badge.tone} label={badge.label} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          <ErrorText id="prod-spec-cells-error">{error}</ErrorText>
        </div>
      </Card>
    </div>
  );
}

function ExceptionCellCard({
  cell,
  onUpdateCellDraft,
  onResolveCell,
}: {
  cell: SellerSpecCell;
  onUpdateCellDraft: Props["onUpdateCellDraft"];
  onResolveCell: Props["onResolveCell"];
}) {
  const badge = getCellBadgeProps(cell.cellStatus);
  const draftValue = cell.confirmedValue ?? cell.extractedValue ?? "";
  const confidencePct = cell.confidence !== null ? `${Math.round(cell.confidence * 100)}%` : "미측정";

  return (
    <div className="grid gap-3 rounded-xl border border-(--danger) bg-danger-soft/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SellerStatusBadge tone={badge.tone} label={badge.label} />
          <strong className="text-sm">
            {cell.sizeLabel} · {MEASURE_KEY_LABELS[cell.measureKey] ?? cell.measureKey}
          </strong>
          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-(--sub)">
            신뢰도 {confidencePct}
          </span>
        </div>
        {cell.cropRef && (
          <span className="text-[11px] font-semibold text-(--sub)">상세 이미지 영역 참조</span>
        )}
      </div>

      {cell.anomalyReason && (
        <p className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-(--danger)">
          감지 사유: {cell.anomalyReason}
        </p>
      )}

      <div className="grid items-center gap-3 sm:grid-cols-[72px_1fr]">
        {cell.cropRef && (
          <div className="size-18 overflow-hidden rounded-lg border border-(--line) bg-white">
            <AssetImage src={cell.cropRef} alt={`${cell.sizeLabel} 원본 크롭`} width={72} height={72} className="size-full object-cover" />
          </div>
        )}
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-(--sub)">측정 기준:</span>
            <button
              type="button"
              aria-pressed={cell.measureBasis === "single_x2"}
              onClick={() => onUpdateCellDraft(cell.cellId, { measureBasis: "single_x2" })}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                cell.measureBasis === "single_x2" ? "bg-(--brand) text-white" : "border border-(--line) bg-white text-(--sub)"
              }`}
            >
              단면 ×2
            </button>
            <button
              type="button"
              aria-pressed={cell.measureBasis === "circumference"}
              onClick={() => onUpdateCellDraft(cell.cellId, { measureBasis: "circumference" })}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                cell.measureBasis === "circumference" ? "bg-(--brand) text-white" : "border border-(--line) bg-white text-(--sub)"
              }`}
            >
              둘레 기준
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label={`${cell.sizeLabel} ${MEASURE_KEY_LABELS[cell.measureKey] ?? cell.measureKey} 확정 값`}
              value={draftValue}
              onChange={(e) => onUpdateCellDraft(cell.cellId, { confirmedValue: e.target.value })}
              placeholder="수치 직접 입력 (예: 38)"
              className="h-9 w-40 rounded-lg border border-(--line) bg-white px-3 text-xs font-bold outline-none focus:border-(--brand)"
            />
            <button
              type="button"
              onClick={() =>
                onResolveCell(cell.cellId, {
                  status: "approved",
                  confirmedValue: draftValue.trim() || null,
                  measureBasis: cell.measureBasis === "unknown" ? "circumference" : cell.measureBasis,
                })
              }
              className="cursor-pointer rounded-[10px] bg-(--brand) px-3 py-2 text-xs font-bold text-white hover:bg-brand-hover"
            >
              확정 반영
            </button>
            <button
              type="button"
              onClick={() =>
                onResolveCell(cell.cellId, {
                  status: "missing_fixed",
                  confirmedValue: null,
                  measureBasis: cell.measureBasis,
                })
              }
              className="cursor-pointer rounded-[10px] border border-(--line) bg-white px-3 py-2 text-xs font-bold text-(--brand) hover:bg-(--field)"
            >
              미기재 유지
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
