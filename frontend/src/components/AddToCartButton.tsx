"use client";

import Link from "next/link";
import { useQuickAdd } from "@/entities/cart/useQuickAdd";
import { useCartDialog } from "./CartDialog";

type Props = { productId: string; option: string; name: string; label: string; className: string };

/** 한 개를 담고 담겼다고 알린다. 담지 못하면 이유를 알린다. */
export function AddToCartButton({ productId, option, name, label, className }: Props) {
  const { add, error, ready, pending } = useQuickAdd(productId, option);
  const { showAdded } = useCartDialog();

  return (
    <div>
      <button
        type="button"
        aria-label={`${name} ${label}`}
        disabled={!ready}
        aria-busy={pending}
        onClick={async () => {
          const line = await add();
          if (line) showAdded([line]);
        }}
        className={className}
      >
        {label}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-danger">
        {error} <Link className="underline" href={`/products/${productId}`}>상품 상세 보기</Link>
      </p>}
    </div>
  );
}
