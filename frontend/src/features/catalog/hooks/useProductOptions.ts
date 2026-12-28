import { useEffect, useRef, useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import { won } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { PurchaseProduct } from "@/entities/product/api";

export function useProductOptions(item: PurchaseProduct, initialSizeId?: string | null) {
  const [choice, setChoice] = useState(() => {
    if (initialSizeId === null) return "";
    return item.options.find(option => option.stock > 0 &&
      (initialSizeId === undefined || option.sizeId === initialSizeId))?.optionId ?? "";
  });
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const { dispatch, error, ready } = useCart();
  const { open } = useCartDialog();
  const selected = item.options.find(o => o.optionId === choice);
  const available = !item.soldOut && !!selected && quantity <= selected.stock;
  const total = won((item.unitPrice + (selected?.extraPrice ?? 0)) * quantity);
  const canAdd = ready && available;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function dismiss() {
    window.clearTimeout(timer.current);
    setAdded(false);
  }

  function select(option: string) {
    if (choice === option) return;
    dismiss();
    setChoice(option);
    setQuantity(1);
  }

  function changeQuantity(delta: -1 | 1) {
    const next = quantity + delta;
    if (next < 1 || next > (selected?.stock ?? 0) || !Number.isSafeInteger(next)) return;
    dismiss();
    setQuantity(next);
  }

  function addToCart() {
    dismiss();
    if (!canAdd || !selected) return;
    if (!dispatch({ type: "add", productId: item.productId, optionId: choice, option: selected.name, quantity }, [item])) return;
    setAdded(true);
    timer.current = window.setTimeout(() => setAdded(false), 3000);
  }

  function openCart() {
    dismiss();
    open();
  }

  return {
    choice, selected, select, quantity, changeQuantity, total, available,
    added, dismiss, canAdd, addToCart, openCart, error,
  };
}
