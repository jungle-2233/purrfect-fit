import { useEffect, useRef, useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import { CART_LIMIT, won } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { Product } from "../types";

export function useProductOptions(item: Product) {
  const [choice, setChoice] = useState(item.selected);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const { count, dispatch, error, ready } = useCart();
  const { open } = useCartDialog();
  const available = item.unitPrice !== null && !item.soldOut;
  const total = item.unitPrice === null ? item.price : won(item.unitPrice * quantity);
  const exceedsLimit = count + quantity > CART_LIMIT;
  const canAdd = ready && available && !exceedsLimit;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function dismiss() {
    window.clearTimeout(timer.current);
    setAdded(false);
  }

  function select(option: string) {
    if (choice === option) return;
    dismiss();
    setChoice(option);
  }

  function changeQuantity(delta: -1 | 1) {
    const next = quantity + delta;
    if (next < 1 || next > CART_LIMIT) return;
    dismiss();
    setQuantity(next);
  }

  function addToCart() {
    dismiss();
    if (!canAdd) return;
    if (!dispatch({ type: "add", productId: item.productId, option: choice, quantity })) return;
    setAdded(true);
    timer.current = window.setTimeout(() => setAdded(false), 3000);
  }

  function openCart() {
    dismiss();
    open();
  }

  return {
    choice, select, quantity, changeQuantity, total, available, exceedsLimit,
    added, dismiss, canAdd, addToCart, openCart, error,
  };
}
