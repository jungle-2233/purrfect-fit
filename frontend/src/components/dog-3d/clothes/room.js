/**
 * 옷을 얼마나 모아 둘지. 휴대폰과 태블릿은 메모리가 적어서 적게 모아 둔다.
 * most = 화면이 들고 있을 옷, keeps.tables = 일꾼이 계산 도중의 표까지 남겨 둘 옷, keeps.shelf = 다음에 다시 쓰게 브라우저에 둘 옷(shelf.js, 한 벌에 약 5MB),
 * spare = 화면은 들고 있지 않고 브라우저에만 미리 만들어 둘 옷. 메모리를 더 쓰지 않으면서 여러 상품의 사이즈를 다 준비해 둔다
 */
export const roomFor = (isTouch) =>
  isTouch ? { most: 11, spare: 0, keeps: { tables: 1, shelf: 16 } } : { most: 16, spare: 20, keeps: { tables: 4, shelf: 40 } };

/**
 * 누르기 전에 여러 벌을 미리 만들 때 일을 나눠 맡을 일꾼의 수(tailor.js의 helpers). 한 명이 메모리를 0.1~0.2GB 쓰고, 다 만들면 보낸다.
 * 휴대폰과 태블릿, 메모리나 CPU 코어가 적은 컴퓨터에서는 강아지의 움직임이 느려질 수 있어 두지 않는다
 */
export function helpersFor(isTouch) {
  const { hardwareConcurrency: cores, deviceMemory: memory = 8 } = navigator; // deviceMemory는 크롬에만 있다
  if (isTouch || memory < 8 || cores < 6) return 0;
  return cores < 8 ? 1 : 2;
}
