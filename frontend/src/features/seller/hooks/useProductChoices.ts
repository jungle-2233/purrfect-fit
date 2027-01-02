import { useEffect, useState } from "react";
import { fetchProductChoices } from "../productsApi";
import type { ProductChoices } from "../productTypes";

/** 상품 등록 화면에서 고를 카테고리와 특징을 불러온다. undefined면 불러오는 중이다. */
export function useProductChoices() {
  const [choices, setChoices] = useState<ProductChoices | "failed">();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let isActive = true;
    fetchProductChoices().then(
      (loaded) => { if (isActive) setChoices(loaded); },
      () => { if (isActive) setChoices("failed"); },
    );
    return () => { isActive = false; };
  }, [tries]);

  function retry() {
    setChoices(undefined);
    setTries((count) => count + 1);
  }

  return { choices: choices === "failed" ? undefined : choices, isFailed: choices === "failed", retry };
}
