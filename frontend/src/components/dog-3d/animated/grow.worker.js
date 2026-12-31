// 화면과 따로 도는 일꾼. 털을 심는다.
import { growTo } from "./grow.js";

self.onmessage = async ({ data: { id, whole, upTo, dog } }) => {
  // 화면에 차례를 넘길 일이 없다. 못 심으면 null을 보내 화면 쪽에서 심게 한다
  const grown = await growTo(whole, upTo, dog, undefined, () => {}).catch(() => null);
  self.postMessage({ id, grown }, Object.values(grown ?? {}).filter(ArrayBuffer.isView).map(({ buffer }) => buffer));
};
