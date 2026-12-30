"use client";

import { useState, type ReactNode } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import type { CartLine } from "@/entities/cart/types";
import { optionGroups, splitSelection } from "@/entities/product/wornOption";

type Props = {
  item: PurchaseProduct;
  choice?: string;
  onSelect: (id: string, name: string) => void;
  quantity?: number;
  lines?: CartLine[];
  fixedSize?: string;
  /** 아직 아무것도 고르지 않았을 때 골라 둘 사이즈. 고른 것을 해제하면 onSelect("", "")로 알리니, 그 뒤에는 넘기지 않는다. */
  initialSize?: string;
  /** 사이즈 버튼과 같은 줄에 놓을 버튼 */
  children?: ReactNode;
};

export function ColorSizePicker({ item, choice, onSelect, quantity, lines, fixedSize, initialSize, children }: Props) {
  const [partial, setPartial] = useState<ReturnType<typeof splitSelection> | null>(null);
  const current = item.options.find(o => o.optionId === choice);
  const selected = fixedSize ? { size: fixedSize } : partial ?? (current ? splitSelection(current.name) : { size: initialSize });
  const reserved = new Map(lines?.filter(l => l.productId === item.productId && l.optionId !== choice)
    .map(l => [l.optionId ?? "", l.quantity]));
  const groups = optionGroups(item, selected, quantity, reserved);

  return (
    <div className="grid w-full min-w-0 gap-2">
      {groups.filter(group => !fixedSize || group.label === "색상").map(({ label, buttons }) => (
        <div key={label} className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={label} className="flex flex-wrap gap-1.5 font-bold">
            {buttons.map(({ value, hex, status, option, next, pressed }) => (
              <button key={value} type="button" disabled={!!status} aria-pressed={pressed}
                onClick={() => {
                  if (option) {
                    setPartial(null);
                    onSelect(option.optionId, option.name);
                  } else {
                    setPartial(pressed ? null : next);
                    if (pressed && initialSize) onSelect("", "");
                  }
                }}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-surface-muted px-3 text-[14px] text-foreground enabled:hover:bg-brand-soft enabled:aria-pressed:bg-brand enabled:aria-pressed:text-white disabled:cursor-not-allowed disabled:opacity-50">
                {hex && <span aria-hidden className={`size-3.5 rounded-full border ${pressed ? "border-white/70" : "border-black/10"}`} style={{ backgroundColor: hex }} />}
                {value}{status && <span className="text-xs">{status}</span>}
              </button>
            ))}
          </div>
          {label === "사이즈" && children}
        </div>
      ))}
      {current && (partial || groups.some(group => group.buttons.some(b => b.status))) && (
        <button type="button" className="justify-self-start text-xs text-foreground-muted underline underline-offset-2"
          onClick={() => {
            setPartial(partial ? null : {});
            if (!lines) onSelect("", "");
          }}>
          {partial ? "변경 취소" : "옵션 다시 선택"}
        </button>
      )}
    </div>
  );
}
