import { hasSaleColors } from "@/entities/product/wornOption";
import { useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import { won } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { PurchaseProduct } from "@/entities/product/api";

export function useProductOptions(item: PurchaseProduct, initialSizeId?: string | null) {
  const [choice, setChoice] = useState(() => {
    if (hasSaleColors(item) || initialSizeId === null) return "";
    return item.options.find(option => option.stock > 0 &&
      (initialSizeId === undefined || option.sizeId === initialSizeId))?.optionId ?? "";
  });
  const [quantity, setQuantity] = useState(1);
  const { dispatch, error, ready } = useCart();
  const { showAdded, hideAdded } = useCartDialog();
  const selected = item.options.find(o => o.optionId === choice);
  const available = !item.soldOut && !!selected && quantity <= selected.stock;
  const total = won((item.unitPrice + (selected?.extraPrice ?? 0)) * quantity);
  const canAdd = ready && available;

  function select(option: string) {
    if (choice === option) return;
    hideAdded();
    setChoice(option);
    setQuantity(1);
  }

  function changeQuantity(delta: -1 | 1) {
    const next = quantity + delta;
    if (next < 1 || next > (selected?.stock ?? 0) || !Number.isSafeInteger(next)) return;
    hideAdded();
    setQuantity(next);
  }

  function addToCart() {
    hideAdded();
    if (!canAdd || !selected) return;
    const line = { productId: item.productId, optionId: choice, option: selected.name, quantity };
    if (dispatch({ type: "add", ...line }, [item])) showAdded([line]);
  }

  return {
    choice, selected, select, quantity, changeQuantity, total, available,
    canAdd, addToCart, error,
  };
}
