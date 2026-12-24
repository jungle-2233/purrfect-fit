/** 빈칸은 '모름'이라 오류가 아니다. label에는 조사까지 넣는다. 예: "가슴둘레는" */
export function numberError(text: string, label: string): string | undefined {
  const value = text.trim();
  if (!value || (/^\d+(\.\d+)?$/.test(value) && Number(value) > 0)) return undefined;
  return `${label} 0보다 큰 숫자로 입력해 주세요.`;
}
