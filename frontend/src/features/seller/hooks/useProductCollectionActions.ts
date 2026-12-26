"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import { parseOptionalMeasure } from "../productFormHelpers";
import type { SellerProductDetail, SellerProductOption, SellerProductSize } from "../types";

export function useProductCollectionActions(
  setDetail: Dispatch<SetStateAction<SellerProductDetail>>,
  clearErrorKey: (key: string) => void,
) {
  const addSizeRow = useCallback(() => {
    setDetail((prev) => ({
      ...prev,
      sizes: [
        ...prev.sizes,
        {
          sizeLabel: "",
          neckCm: null,
          chestCm: null,
          backCm: null,
          sleeveCm: null,
          widthCm: null,
          sortOrder: prev.sizes.length + 1,
        },
      ],
    }));
    clearErrorKey("sizes");
  }, [clearErrorKey, setDetail]);

  const removeSizeRow = useCallback(
    (index: number) => {
      setDetail((prev) => ({
        ...prev,
        sizes: prev.sizes
          .filter((_, idx) => idx !== index)
          .map((row, idx) => ({ ...row, sortOrder: idx + 1 })),
      }));
    },
    [setDetail],
  );

  const updateSizeRow = useCallback(
    (index: number, field: keyof SellerProductSize, rawValue: string) => {
      setDetail((prev) => ({
        ...prev,
        sizes: prev.sizes.map((row, idx) => {
          if (idx !== index) return row;
          if (field === "sizeLabel") return { ...row, sizeLabel: rawValue };
          return { ...row, [field]: parseOptionalMeasure(rawValue) };
        }),
      }));
      clearErrorKey("sizes");
    },
    [clearErrorKey, setDetail],
  );

  const addOptionRow = useCallback(() => {
    setDetail((prev) => ({
      ...prev,
      options: [
        ...prev.options,
        {
          sizeLabel: prev.sizes[0]?.sizeLabel || null,
          name: "",
          extraPrice: 0,
          stock: 10,
          isActive: true,
          sortOrder: prev.options.length + 1,
        },
      ],
    }));
    clearErrorKey("options");
  }, [clearErrorKey, setDetail]);

  const removeOptionRow = useCallback(
    (index: number) => {
      setDetail((prev) => ({
        ...prev,
        options: prev.options
          .filter((_, idx) => idx !== index)
          .map((opt, idx) => ({ ...opt, sortOrder: idx + 1 })),
      }));
    },
    [setDetail],
  );

  const updateOptionRow = useCallback(
    <K extends keyof SellerProductOption>(index: number, field: K, value: SellerProductOption[K]) => {
      setDetail((prev) => ({
        ...prev,
        options: prev.options.map((opt, idx) => (idx === index ? { ...opt, [field]: value } : opt)),
      }));
      clearErrorKey("options");
    },
    [clearErrorKey, setDetail],
  );

  const addTag = useCallback(
    (tag: string) => {
      const trimmed = tag.trim();
      if (!trimmed) return;
      setDetail((prev) => (prev.tags.includes(trimmed) ? prev : { ...prev, tags: [...prev.tags, trimmed] }));
    },
    [setDetail],
  );

  const removeTag = useCallback(
    (tag: string) => {
      setDetail((prev) => ({ ...prev, tags: prev.tags.filter((item) => item !== tag) }));
    },
    [setDetail],
  );

  const addKeyword = useCallback(
    (keyword: string) => {
      const trimmed = keyword.trim();
      if (!trimmed) return;
      setDetail((prev) =>
        prev.searchKeywords.includes(trimmed)
          ? prev
          : { ...prev, searchKeywords: [...prev.searchKeywords, trimmed] },
      );
    },
    [setDetail],
  );

  const removeKeyword = useCallback(
    (keyword: string) => {
      setDetail((prev) => ({
        ...prev,
        searchKeywords: prev.searchKeywords.filter((item) => item !== keyword),
      }));
    },
    [setDetail],
  );

  return {
    addSizeRow,
    removeSizeRow,
    updateSizeRow,
    addOptionRow,
    removeOptionRow,
    updateOptionRow,
    addTag,
    removeTag,
    addKeyword,
    removeKeyword,
  };
}
