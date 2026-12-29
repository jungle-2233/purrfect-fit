export interface CartLine {
  productId: string;
  option: string;
  optionId?: string;
  quantity: number;
  selected?: boolean;
}

export type CartReplacement = {
  type: "replaceSoldOut"; line: CartLine; replacement: CartLine; unitPrice: number; approvalId: string;
};

export type CartAction =
  | { type: "purchased"; expected: CartLine[]; items: CartLine[]; guestSelection?: CartLine[] }
  | { type: "addMany"; lines: CartLine[] }
  | { type: "prepareOrder"; expected: CartLine[]; selected: CartLine[]; add?: CartLine }
  | { type: "select"; line?: CartLine; selected: boolean }
  | { type: "removeMany"; expected: CartLine[]; all: boolean }
  | { type: "add"; optionId?: string; productId: string; option: string; quantity?: number }
  | { type: "change"; optionId?: string; line: CartLine; option: string }
  | { type: "quantity"; line: CartLine; delta: 1 | -1 }
  | { type: "remove"; line: CartLine };
