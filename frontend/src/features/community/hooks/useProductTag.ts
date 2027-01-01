import { useRef, useState } from "react";
import { recognizeProduct } from "../api";
import type { Purchase } from "../types";

/** idle: 사진 없음, looking: 찾는 중, found: AI가 넣음, none: 못 찾음, picked: 보호자가 고르거나 뺌 */
type Tag = { status: "idle" | "looking" | "found" | "none" | "picked"; purchase: Purchase | null };

/** 맨 앞 사진을 보고 산 상품을 자동으로 태그한다. 보호자가 고르거나 빼면 그 뒤로는 AI가 바꾸지 않는다. */
export function useProductTag() {
  const [tag, setTag] = useState<Tag>({ status: "idle", purchase: null });
  const isPicked = useRef(false);
  const looked = useRef<string>(undefined); // 이미 본 맨 앞 사진. 그대로면 AI를 또 부르지 않는다
  const latest = useRef(0); // 사진이 또 바뀌거나 직접 고르면 늦게 온 결과를 버린다

  async function look(photo: string | undefined) {
    if (isPicked.current || photo === looked.current) return;
    looked.current = photo;
    const request = ++latest.current;
    if (!photo) return setTag({ status: "idle", purchase: null });
    setTag({ status: "looking", purchase: null });
    let purchase: Purchase | null = null;
    try {
      purchase = await recognizeProduct(photo);
    } catch (cause) {
      console.error("사진 속 상품을 찾지 못했어요.", cause);
    }
    if (request === latest.current) setTag({ status: purchase ? "found" : "none", purchase });
  }

  function pick(purchase: Purchase | null) {
    isPicked.current = true;
    latest.current += 1;
    setTag({ status: "picked", purchase });
  }

  return { tag, look, pick };
}
export type ProductTag = Tag;
