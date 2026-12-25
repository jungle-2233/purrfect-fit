"use client";

import { useCart } from "@/entities/cart/useCart";
import { useCartDialog } from "./CartDialog";

type Props = { productId: string; option: string; name: string; label: string; className: string };

/** 한 개를 담고 장바구니를 열어 보여 준다. 담지 못하면 이유를 알린다. */
export function AddToCartButton({ productId, option, name, label, className }: Props) {
  const { dispatch, error, ready } = useCart();
  const { open } = useCartDialog();

  return (
    <div>
      <button
        type="button"
        aria-label={`${name} ${label}`}
        disabled={!ready}
        onClick={() => {
          if (dispatch({ type: "add", productId, option })) open();
        }}
        className={className}
      >
        {label}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
