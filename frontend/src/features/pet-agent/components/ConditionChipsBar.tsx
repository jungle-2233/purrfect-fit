"use client";

import type { ActiveCondition, ProductCategory } from "../types";

const CATEGORY_TABS: Array<{ id: ProductCategory; label: string }> = [
  { id: "all", label: "전체" },
  { id: "clothes", label: "옷" },
  { id: "harness", label: "하네스" },
  { id: "food", label: "사료" },
  { id: "snack", label: "간식" },
  { id: "gear", label: "용품" },
];

interface ConditionChipsBarProps {
  categoryTab: ProductCategory;
  onChangeCategory: (category: ProductCategory) => void;
  activeConditions: ActiveCondition[];
  blockedByConditionIds: string[];
  onRemoveCondition: (id: string) => void;
  showConditionChips: boolean;
}

export function ConditionChipsBar({
  categoryTab,
  onChangeCategory,
  activeConditions,
  blockedByConditionIds,
  onRemoveCondition,
  showConditionChips,
}: ConditionChipsBarProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-[6px]">
        {CATEGORY_TABS.map((tab) => {
          const isSelected = tab.id === categoryTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeCategory(tab.id)}
              className={`h-[32px] rounded-[16px] px-[14px] text-[13px] font-bold transition ${
                isSelected
                  ? "bg-brand text-white"
                  : "bg-white/60 text-foreground hover:bg-white/90"
              }`}
            >
              {tab.label}
            </button>
          );
        })}

        {showConditionChips && (
          <span className="ml-auto text-[12px] font-medium text-foreground-muted">
            프로필 · 구매 이력 · 원료/치수 근거 반영
          </span>
        )}
      </div>

      {showConditionChips && activeConditions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {activeConditions.map((cond) => {
            const isBlocking = blockedByConditionIds.includes(cond.id);
            return (
              <span
                key={cond.id}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-bold ${
                  isBlocking
                    ? "bg-danger-soft text-danger"
                    : cond.priority === "required"
                      ? "bg-brand-soft text-brand"
                      : "bg-white/80 text-foreground"
                }`}
              >
                <span>
                  {cond.priority === "required" ? "필수 · " : ""}
                  {cond.label}
                </span>
                <button
                  type="button"
                  aria-label={`${cond.label} 조건 제거`}
                  onClick={() => onRemoveCondition(cond.id)}
                  className="ml-0.5 rounded-full px-1 text-foreground-muted hover:bg-black/10 hover:text-foreground"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
