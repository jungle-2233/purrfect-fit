export function acceptSearch(request: number, current: number, locked: string | null) {
  return request === current && !locked;
}

export function readBudget(text: string) {
  const amounts = [...text.replaceAll(",", "").matchAll(/(?:(\d+)만\s*)?(?:(\d+)천\s*)?(\d*)\s*원/g)];
  if (amounts.length !== 1) return null;
  const [, ten, thousand, units] = amounts[0];
  return Number(ten || 0) * 10000 + Number(thousand || 0) * 1000 + Number(units) || null;
}

export function readChest(text: string) {
  const values = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:cm|센티)/gi)];
  if (values.length !== 1 || /목둘레|등길이|아니|[?？]|추정|아마|[-−]/.test(text)) return null;
  const cm = Number(values[0][1]);
  return cm > 0 && cm <= 200 ? cm : null;
}

export function consent(text: string) {
  return /^(응|네|좋아|그래)(그렇게)?(주문할게요?|바꿔줘|빼줘)?[.!]?$/.test(text.replace(/[\s,]/g, ""));
}

export type Choice = {
  productId: string; optionId: string; name: string; price: number; verdict: string;
  sizeLabel: string | null; slackCm: number | null;
  neckCm: number | null; chestCm: number | null; backCm: number | null;
};
export type Owned = {
  verdict: string; slackCm: number | null; blanket: boolean; rejectedSnack: string | null;
};
export type Quote = { vest: Choice; snack: Choice; total: number; replacement: Choice | null };

export function orderPath(items: Choice[]) {
  const params = new URLSearchParams();
  for (const item of items) {
    params.append("product", item.productId);
    params.append("optionId", item.optionId);
  }
  return `/order?${params}`;
}
