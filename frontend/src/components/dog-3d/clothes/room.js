/**
 * 옷을 얼마나 모아 둘지. 휴대폰과 태블릿은 메모리가 적어서 적게 모아 둔다.
 * most = 화면이 들고 있을 옷, keeps.tables = 일꾼이 계산 도중의 표까지 남겨 둘 옷, keeps.shelf = 다음에 다시 쓰게 브라우저에 둘 옷(shelf.js, 한 벌에 약 5MB)
 */
export const roomFor = (isTouch) =>
  isTouch ? { most: 5, keeps: { tables: 1, shelf: 8 } } : { most: 12, keeps: { tables: 4, shelf: 20 } };
