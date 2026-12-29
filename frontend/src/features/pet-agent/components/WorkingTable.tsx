import { useLayoutEffect, useRef, useState } from "react";
import type { ShoppingProduct, ShoppingRow } from "../types";
import { exclusionReason } from "../recommendationPanel";
import { BagRow, type BagRowProps } from "./BagRow";

interface Props {
  rows: ShoppingRow[];
  selection: (item: ShoppingProduct) => BagRowProps["variant"];
  petId: string;
  onSelect: (key: string, productId: string | null, name: string) => void;
  previewFor: (item: ShoppingProduct) => { isOn: boolean; label: string; toggle: () => void } | undefined;
}

export function WorkingTable({ rows, petId, onSelect, previewFor, selection }: Props) {
  const [tab, setTab] = useState("");
  const current = rows.length > 1 && rows.some(row => row.key === tab) ? tab : "";
  const tabs = [{ key: "", label: "전체" }, ...rows];
  const positions = useRef(new Map<string, number>());
  const viewport = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = positions.current.get(current) ?? 0;
  }, [current]);

  return (
    <>
      {rows.length > 1 && (
        <div className="flex shrink-0 gap-2 overflow-x-auto" role="group" aria-label="쇼핑 품목">
          {tabs.map(({ key, label }) => (
            <button type="button" key={key} onClick={() => setTab(key)} aria-pressed={key === current}
              className="min-h-11 shrink-0 rounded-full bg-white/70 px-4 text-sm font-bold text-brand aria-pressed:bg-brand aria-pressed:text-white">
              {label}
            </button>
          ))}
        </div>
      )}
      <div ref={viewport} className="min-h-0 flex-1 touch-pan-y space-y-4 overflow-y-auto pr-1 [scrollbar-width:thin]"
        onScroll={e => positions.current.set(current, e.currentTarget.scrollTop)}
        onTouchStart={e => {
          const touch = e.touches[0];
          start.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={e => {
          if (!start.current || rows.length < 2) return;
          const dx = e.changedTouches[0].clientX - start.current.x;
          const dy = e.changedTouches[0].clientY - start.current.y;
          start.current = null;
          if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 2) return;
          const index = tabs.findIndex(t => t.key === current);
          setTab(tabs[index - Math.sign(dx)]?.key ?? current);
        }}>
        {rows.filter(row => !current || row.key === current).map(row => (
          <section key={row.key} className="space-y-2">
            <h3 className="text-sm font-bold">{row.label} · {row.quantity}개</h3>
            {!row.cards.length && <p>지금 조건에 맞는 상품이 없어요.</p>}
            <ul className="space-y-2.5">
              {row.cards.map(item => {
                const isPicked = row.selectedId === item.productId;
                if (item.bucket === "excluded") return (
                  <li key={item.productId} className="rounded-[22px] bg-white/55 p-4 text-sm">
                    {item.name} · 제외 · {exclusionReason(item)}
                  </li>
                );
                return <BagRow key={item.productId} item={item} petId={petId}
                  variant={selection(item)}
                  checkNotice={row.notices?.[item.productId]}
                  needsCheck={item.bucket === "needs_check"}
                  preview={item.bucket === "recommended" ? previewFor(item) : undefined}
                  pick={item.bucket === "recommended" ? {
                    isPicked, toggle: () => onSelect(row.key, isPicked ? null : item.productId, item.name),
                  } : undefined} />;
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
