import type { CartLine } from "@/entities/cart/types";

type OrderParams = {
  product?: string | string[];
  optionId?: string | string[];
  option?: string | string[];
  quantity?: string | string[];
};

export function parseOrder({ product, optionId, option, quantity }: OrderParams) {
  if (product === undefined && optionId === undefined && option === undefined && quantity === undefined) {
    return { kind: "cart" } as const;
  }
  if (!product || (Array.isArray(product) && (!product.length || product.some(id => !id.trim()) ||
      new Set(product).size !== product.length))) return { kind: "invalid-product" } as const;

  const choices = optionId ?? option;
  if (Array.isArray(product)) {
    if (quantity !== undefined) return { kind: "invalid-quantity" } as const;
    if (!Array.isArray(choices) || choices.length !== product.length || choices.some(id => !id.trim())) {
      return { kind: "invalid-option" } as const;
    }
    const lines = product.map((productId, index) => ({
      productId, quantity: 1,
      ...(optionId !== undefined ? { optionId: choices[index], option: "" } : { option: choices[index] }),
    }));
    return { kind: "multiple", lines } as const;
  }
  if (!product.trim()) return { kind: "invalid-product" } as const;
  if (typeof choices !== "string" || !choices.trim()) return { kind: "invalid-option" } as const;

  // 수량을 보내지 않던 기존 즉시 구매 링크는 1개로 처리한다.
  const raw = quantity === undefined ? "1" : quantity;
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    return { kind: "invalid-quantity" } as const;
  }

  const line: CartLine = {
    productId: product,
    ...(optionId !== undefined ? { optionId: choices } : {}),
    option: typeof option === "string" ? option : "",
    quantity: Number(raw),
  };
  return { kind: "direct", line } as const;
}
