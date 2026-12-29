import { hasSaleColors } from "@/entities/product/wornOption";
import { useState } from "react";
import { usePurchase } from "@/components/usePurchase";
import type { PurchaseProduct } from "@/entities/product/api";

export function useProductOptions(item: PurchaseProduct, initialSizeId?: string | null) {
  const [choice, setChoice] = useState(() => {
    if (hasSaleColors(item) || initialSizeId === null) return "";
    return item.options.find(option => option.stock > 0 &&
      (initialSizeId === undefined || option.sizeId === initialSizeId))?.optionId ?? "";
  });
  const selected = item.options.find(o => o.optionId === choice);
  const { hideAdded, ...purchase } = usePurchase(item, selected);

  function select(option: string) {
    if (choice === option) return;
    hideAdded();
    setChoice(option);
  }

  return { choice, selected, select, ...purchase };
}
