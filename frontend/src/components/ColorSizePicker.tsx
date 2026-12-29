"use client";

import { useState } from "react";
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
};

export function ColorSizePicker({ item, choice, onSelect, quantity, lines, fixedSize }: Props) {
  const [partial, setPartial] = useState<ReturnType<typeof splitSelection> | null>(null);
  const current = item.options.find(o => o.optionId === choice);
  const selected = fixedSize ? { size: fixedSize } : partial ?? splitSelection(current?.name);
  const reserved = new Map(lines?.filter(l => l.productId === item.productId && l.optionId !== choice)
    .map(l => [l.optionId ?? "", l.quantity]));
  const groups = optionGroups(item, selected, quantity, reserved);

  return (
    <div className="grid w-full min-w-0 gap-2">
      {groups.filter(group => !fixedSize || group.label === "색상").map(({ label, buttons }) => (
        <div key={label} role="group" aria-label={label}
          className="flex flex-wrap gap-1.5 font-bold">
          {buttons.map(({ value, hex, status, option, next, pressed }) => (
            <button key={value} type="button" disabled={!!status} aria-pressed={pressed}
              onClick={() => {
                if (option) {
                  setPartial(null);
                  onSelect(option.optionId, option.name);
                } else setPartial(pressed ? null : next);
              }}
              className="inline-flex min-h-9 min-w-11 items-center justify-center gap-1.5 rounded-full border border-surface-border bg-white px-3 py-1.5 text-[13px] enabled:hover:border-brand enabled:aria-pressed:border-brand enabled:aria-pressed:bg-brand enabled:aria-pressed:text-white disabled:cursor-not-allowed disabled:border-neutral-200 disabled:bg-neutral-100 disabled:text-neutral-500">
              {hex && <span aria-hidden className="size-3.5 rounded-full border border-black/10" style={{ backgroundColor: hex }} />}
              {value}{status && <span className="text-xs">{status}</span>}
            </button>
          ))}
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
