import { useEarlyOutfits } from "./useEarlyOutfits";

/** 보이는 것 없이 옷만 미리 만든다. 값의 뜻은 useEarlyOutfits와 같다. */
export function EarlyMaker(props: { isDressingRoom: boolean; productId: string | null }) {
  useEarlyOutfits(props.isDressingRoom, props.productId);
  return null;
}
