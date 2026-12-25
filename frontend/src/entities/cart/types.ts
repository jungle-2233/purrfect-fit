export interface CartLine {
  productId: string;
  option: string;
  quantity: number;
  selected?: boolean;
}

export type CartAction =
  | { type: "addMany"; lines: CartLine[] }
  | { type: "select"; line?: CartLine; selected: boolean }
  | { type: "removeMany"; expected: CartLine[]; all: boolean }
  | { type: "add"; productId: string; option: string; quantity?: number }
  | { type: "change"; line: CartLine; option: string }
  | { type: "quantity"; line: CartLine; delta: 1 | -1 }
  | { type: "remove"; line: CartLine };
