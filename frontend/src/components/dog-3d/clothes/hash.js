// 큰 자료가 같은지 알아보는 짧은 값(cyrb53). 휴대폰에서 http로 열면 crypto.subtle이 없어 직접 계산한다.

/** 4바이트씩 묶어서 본다. 한 가지 목록으로 맞춰야 브라우저가 빠르게 계산한다 */
function wordsOf(part) {
  const list = typeof part === "string" ? new TextEncoder().encode(part) : part,
    bytes = new Uint8Array(list.buffer, list.byteOffset, list.byteLength),
    whole = bytes.length % 4 === 0,
    from = whole && bytes.byteOffset % 4 === 0 ? bytes : new Uint8Array(Math.ceil(bytes.length / 4) * 4);
  if (from !== bytes) from.set(bytes);
  return new Uint32Array(from.buffer, from.byteOffset, from.length / 4);
}

/**
 * @param parts 글(string)이나 숫자 목록(TypedArray). 순서가 다르면 값도 다르다
 * @returns 16진수 16글자
 */
export function hashOf(parts) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (const words of parts.flatMap((part) => [new Uint32Array([part.length]), wordsOf(part)]))
    for (let i = 0; i < words.length; i++) {
      a = Math.imul(a ^ words[i], 2654435761);
      b = Math.imul(b ^ words[i], 1597334677);
    }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, "0")).join("");
}
