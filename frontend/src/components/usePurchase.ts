import { useState } from "react";
import { won } from "@/entities/cart/cart";
import { useCart } from "@/entities/cart/useCart";
import type { PurchaseProduct } from "@/entities/product/api";
import { useCartDialog } from "./CartDialog";

/** 고른 옵션의 수량, 금액, 담기. 옵션을 바꾸면 수량은 1로 돌아간다. */
export function usePurchase(item: PurchaseProduct, selected: PurchaseProduct["options"][number] | undefined) {
  const [counted, setCounted] = useState({ optionId: "", quantity: 1 });
  const { dispatch, error, ready } = useCart();
  const { showAdded, hideAdded } = useCartDialog();
  const optionId = selected?.optionId ?? "";
  // 이전 옵션으로 돌아와도 예전 수량이 되살아나지 않게, 옵션이 바뀌는 순간 지운다.
  if (counted.optionId !== optionId) setCounted({ optionId, quantity: 1 });
  const quantity = counted.optionId === optionId ? counted.quantity : 1;
  const available = !item.soldOut && !!selected && quantity <= selected.stock;
  const amount = (item.unitPrice + (selected?.extraPrice ?? 0)) * quantity;
  const canAdd = ready && available;

  function changeQuantity(delta: -1 | 1) {
    const next = quantity + delta;
    if (!selected || next < 1 || next > selected.stock || !Number.isSafeInteger(next)) return;
    hideAdded();
    setCounted({ optionId: selected.optionId, quantity: next });
  }

  function addToCart() {
    hideAdded();
    if (!canAdd || !selected) return;
    const line = { productId: item.productId, optionId: selected.optionId, option: selected.name, quantity };
    if (dispatch({ type: "add", ...line }, [item])) showAdded([line]);
  }

  return { quantity, changeQuantity, amount, total: won(amount), available, canAdd, addToCart, error, hideAdded };
}
