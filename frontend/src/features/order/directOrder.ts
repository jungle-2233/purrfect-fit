import type { CartLine } from "@/entities/cart/types";

type OrderParams = {
  product?: string | string[];
  option?: string | string[];
  quantity?: string | string[];
};

export function parseOrder({ product, option, quantity }: OrderParams, limit: number) {
  if (product === undefined) return { kind: "cart" } as const;
  if (Array.isArray(product)) {
    if (!Array.isArray(option) || option.length !== product.length || quantity !== undefined ||
        !product.length || product.length > limit || new Set(product).size !== product.length) {
      return { kind: "invalid-quantity" } as const;
    }
    const lines = product.map((productId, index) => ({ productId, option: option[index], quantity: 1 }));
    return { kind: "multiple", lines } as const;
  }

  // 수량을 보내지 않던 기존 즉시 구매 링크는 1개로 처리한다.
  const raw = quantity === undefined ? "1" : quantity;
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw) || Number(raw) > limit) {
    return { kind: "invalid-quantity" } as const;
  }

  const line: CartLine = {
    productId: typeof product === "string" ? product : "",
    option: typeof option === "string" ? option : "",
    quantity: Number(raw),
  };
  return { kind: "direct", line } as const;
}
