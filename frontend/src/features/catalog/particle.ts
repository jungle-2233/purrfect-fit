/** 받침이 있으면 앞, 없으면 뒤의 조사를 붙인다. 한글이 아니면 둘 다 적는다. 예: withParticle("콩이", "이", "가") */
export function withParticle(word: string, closed: string, open: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${closed}(${open})`;
  return word + (code % 28 > 0 ? closed : open);
}
