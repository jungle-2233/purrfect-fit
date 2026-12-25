export interface CartLine {
  productId: string;
  option: string;
  quantity: number;
}

export type CartAction =
  | { type: "add"; productId: string; option: string; quantity?: number }
  | { type: "change"; line: CartLine; option: string }
  | { type: "quantity"; line: CartLine; delta: 1 | -1 }
  | { type: "remove"; line: CartLine };
