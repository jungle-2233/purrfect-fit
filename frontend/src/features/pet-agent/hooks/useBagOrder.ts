import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { orderIssue, summarize, verifyOrder } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { categoryName, type PurchaseProduct } from "@/entities/product/api";
import { fetchProducts, useProducts } from "@/entities/product/useProducts";
import { getAuthSnapshot } from "@/entities/session/sessionStore";
import { useMockSession } from "@/entities/session/useMockSession";
import { optionToAdd } from "../bag";
import type { ShoppingProduct } from "../types";

export function useBagOrder(garment: ShoppingProduct, optionName?: string) {
  const router = useRouter();
  const { session } = useMockSession();
  const cart = useCart();
  const catalog = useProducts([garment.productId, ...cart.lines.map(line => line.productId)]);
  const [foodOption, setFoodOption] = useState<string>();
  const [pending, setPending] = useState<{
    expected: CartLine[];
    selected: CartLine[];
    add?: CartLine;
    quote: ReturnType<typeof summarize<PurchaseProduct>>;
  }>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const foods = cart.lines.flatMap(line => {
    const product = catalog.products.find(item => item.productId === line.productId);
    if (!line.optionId || product?.category !== categoryName("food")) return [];
    const [row] = summarize([line], [product]).rows;
    return row ? [row] : [];
  });
  const food = (foods.length === 1 ? foods[0] : foods.find(row => row.line.optionId === foodOption))?.line;
  const product = catalog.products.find(item => item.productId === garment.productId);
  const option = product && !product.soldOut ? optionToAdd(product.options, garment.size.recommendedSizeId, optionName) : null;
  const existing = option && cart.lines.find(line => line.productId === garment.productId && line.optionId === option.optionId);
  const ready = cart.ready && catalog.ready && !catalog.error;

  function open() {
    if (!ready || !session || !food || !option) return;
    setError("");
    const add = existing ? undefined : { productId: garment.productId, optionId: option.optionId, option: option.name, quantity: 1 };
    const clothing = existing || add;
    if (!clothing) return;
    const selected = [food, clothing];
    const quote = summarize(selected, catalog.products);
    if (quote.rows.length !== selected.length) {
      setError(orderIssue(selected, catalog.products));
      return;
    }
    setPending({ expected: cart.lines, selected, add, quote });
  }

  async function confirm() {
    if (!pending || !session || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setError("");
    try {
      const products = await fetchProducts(pending.selected.map(line => line.productId), controller.signal);
      if (controller.signal.aborted) return;
      const current = getAuthSnapshot().session;
      if (current?.userId !== session.userId || current.activePetId !== session.activePetId) {
        throw new Error("계정이나 반려견이 변경됐어요. 상품을 다시 확인해 주세요.");
      }
      verifyOrder(pending.selected, pending.quote, products);
      if (!cart.dispatch({ type: "prepareOrder", expected: pending.expected, selected: pending.selected, add: pending.add }, products)) {
        setPending(undefined);
        return;
      }
      setPending(undefined);
      router.push("/order");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setPending(undefined);
        catalog.retry();
        setError(cause instanceof Error ? cause.message : "주문할 상품을 확인하지 못했어요.");
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setChecking(false);
    }
  }

  return {
    foods, food, setFoodOption, option, pending, checking, catalogError: catalog.error, retry: catalog.retry,
    open, confirm, cancel: () => setPending(undefined), error: error || cart.error,
    ready, canOpen: ready && !!session && !!food && !!option,
  };
}
