// 누르기 전에 미리 만들어 둘 옷의 차례를 정한다.

/**
 * 입은 옷이 있으면 그 옷의 바로 옆 사이즈, 다른 상품, 같은 상품의 다른 색상, 더 먼 사이즈 순서다. 누르기 쉬운 것일수록 앞에 둔다.
 * @param outfits 곧 입을 것 같은 옷들 [{ item, sizeLabel, baseUrl }]. 앞에 있는 것부터 만든다. isAimed(마우스를 올린 옷)는 옆 사이즈보다도 먼저다
 * @param worn 입고 있는 옷 { item, sizeLabel, baseUrl }. 안 입었으면 null
 */
export function nextInOrder(outfits, worn) {
  if (!worn) return outfits;
  const { item, sizeLabel } = worn,
    { productId, sizes } = item,
    at = sizes.findIndex((size) => size.sizeLabel === sizeLabel),
    others = sizes.map((size, i) => ({ outfit: { ...worn, sizeLabel: size.sizeLabel }, away: Math.abs(i - at) })),
    sized = (isWanted) =>
      others.filter(({ away }) => isWanted(away)).sort((a, b) => a.away - b.away).map(({ outfit }) => outfit),
    isSame = (outfit) => outfit.item.productId === productId;
  return [
    ...outfits.filter(({ isAimed }) => isAimed),
    ...sized((away) => away === 1),
    ...outfits.filter((outfit) => !isSame(outfit) && !outfit.isAimed),
    ...outfits.filter(isSame).map((outfit) => ({ ...outfit, sizeLabel })),
    ...sized((away) => away > 1),
  ];
}
