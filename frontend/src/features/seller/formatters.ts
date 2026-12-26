const INLINE_TERM_REPLACEMENTS: [RegExp, string][] = [
  [/\(\s*belly_cm\s*\)/g, "(배 길이)"],
  [/\(\s*chest_cm\s*\)/g, "(가슴둘레)"],
  [/\(\s*neck_cm\s*\)/g, "(목둘레)"],
  [/\(\s*back_cm\s*\)/g, "(등길이)"],
  [/\(\s*sleeve_cm\s*\)/g, "(소매길이)"],
  [/\(\s*width_cm\s*\)/g, "(폭)"],
  [/\(\s*milk\s*\)/g, "(우유)"],
  [/\(\s*chicken\s*\)/g, "(닭고기)"],
  [/\(\s*beef\s*\)/g, "(소고기)"],
  [/\(\s*duck\s*\)/g, "(오리고기)"],
  [/\(\s*salmon\s*\)/g, "(연어)"],
  [/\bchest_cm\b/g, "가슴둘레"],
  [/\bneck_cm\b/g, "목둘레"],
  [/\bback_cm\b/g, "등길이"],
  [/\bsleeve_cm\b/g, "소매길이"],
  [/\bwidth_cm\b/g, "폭"],
];

export function humanizeSellerText(text: string): string {
  let result = text;
  for (const [pattern, replacement] of INLINE_TERM_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}
