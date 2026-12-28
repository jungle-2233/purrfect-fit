// 누르기 전에 미리 만들어 둘 옷의 차례를 정한다.

/**
 * 입은 옷이 있으면 그 옷의 다른 사이즈(가까운 것부터), 같은 상품의 다른 색상, 그 밖의 옷 순서다. 바로 옆 버튼일수록 누르기 쉽다.
 * @param outfits 곧 입을 것 같은 옷들 [{ item, sizeLabel, baseUrl }]. 앞에 있는 것부터 만든다
 * @param worn 입고 있는 옷 { item, sizeLabel, baseUrl }. 안 입었으면 null
 */
export function nextInOrder(outfits, worn) {
  if (!worn) return outfits;
  const { item, sizeLabel } = worn,
    { productId, sizes } = item,
    at = sizes.findIndex((size) => size.sizeLabel === sizeLabel),
    others = sizes.map((size, i) => ({ label: size.sizeLabel, away: Math.abs(i - at) })).filter(({ away }) => away),
    isSame = (outfit) => outfit.item.productId === productId;
  return [
    ...others.sort((a, b) => a.away - b.away).map(({ label }) => ({ ...worn, sizeLabel: label })),
    ...outfits.filter(isSame).map((outfit) => ({ ...outfit, sizeLabel })),
    ...outfits.filter((outfit) => !isSame(outfit)),
  ];
}
