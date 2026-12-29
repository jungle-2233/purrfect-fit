// 누르기 전에 미리 만들어 둘 옷의 차례를 정한다.

/** 이 옷의 다른 사이즈들. 가까운 것부터 @param isWanted (몇 칸 떨어진 사이즈인지) => 고를지 */
function otherSizes(outfit, isWanted) {
  const { sizes } = outfit.item,
    at = sizes.findIndex(({ sizeLabel }) => sizeLabel === outfit.sizeLabel);
  return sizes
    .map(({ sizeLabel }, i) => ({ sizeLabel, away: Math.abs(i - at) }))
    .filter(({ away }) => away && isWanted(away))
    .sort((a, b) => a.away - b.away)
    .map(({ sizeLabel }) => ({ ...outfit, sizeLabel, isAimed: false }));
}
const near = (outfit) => otherSizes(outfit, (away) => away === 1);
const far = (outfit) => otherSizes(outfit, (away) => away > 1);
/** 아직 안 입어 본 상품들의 다른 사이즈. 처음 입힐 색상만 본다. 당장 누를 것은 아니라서 브라우저에만 둔다(tailor.js의 spares) */
function spare(outfits) {
  const ids = outfits.map(({ item }) => item.productId),
    firsts = outfits.filter((_, i) => ids.indexOf(ids[i]) === i);
  return [...firsts.flatMap(near), ...firsts.flatMap(far)].map((outfit) => ({ ...outfit, isSpare: true }));
}

/**
 * 입은 옷이 있으면 그 옷의 바로 옆 사이즈, 다른 상품, 같은 상품의 다른 색상, 더 먼 사이즈 순서다. 누르기 쉬운 것일수록 앞에 둔다.
 * 입혀 본 다음에는 사이즈를 바꿔 보기 쉬워서, 맨 뒤에는 다른 상품들의 다른 사이즈를 isSpare로 적어 둔다.
 * @param outfits 곧 입을 것 같은 옷들 [{ item, sizeLabel, baseUrl }]. 앞에 있는 것부터 만든다. isAimed(마우스를 올린 옷)는 옆 사이즈보다도 먼저다
 * @param worn 입고 있는 옷 { item, sizeLabel, baseUrl }. 안 입었으면 null
 */
export function nextInOrder(outfits, worn) {
  if (!worn) return [...outfits, ...spare(outfits)];
  const { item, sizeLabel } = worn,
    isSame = (outfit) => outfit.item.productId === item.productId,
    others = outfits.filter((outfit) => !isSame(outfit));
  return [
    ...outfits.filter(({ isAimed }) => isAimed),
    ...near(worn),
    ...others.filter(({ isAimed }) => !isAimed),
    ...outfits.filter(isSame).map((outfit) => ({ ...outfit, sizeLabel })),
    ...far(worn),
    ...spare(others),
  ];
}
