"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { fetchSellerDashboard, fetchSellerProduct } from "../api";
import { getSellerNoticeGroup, getSellerSubCategories } from "../categories";
import { createInitialProductDetail, hydrateProductDetail } from "../productFormHelpers";
import { validateAndSubmitProduct } from "../productFormSubmit";
import type {
  SellerDashboardBadges,
  SellerProductAction,
  SellerProductCategory,
  SellerProductDetail,
  SellerShippingPolicy,
} from "../types";
import { countUnresolvedSpecCells } from "../validation";
import { useProductCollectionActions } from "./useProductCollectionActions";
import { useProductSpecActions } from "./useProductSpecActions";

function useProductFieldUpdaters(
  setDetail: Dispatch<SetStateAction<SellerProductDetail>>,
  setFieldErrors: Dispatch<SetStateAction<Record<string, string>>>,
  setSummaryErrors: Dispatch<SetStateAction<string[]>>,
  setStatusMessage: Dispatch<SetStateAction<string | null>>,
) {
  const clearErrorKey = useCallback(
    (key: string) => {
      setFieldErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [setFieldErrors],
  );

  const updateField = useCallback(
    <K extends keyof SellerProductDetail>(key: K, value: SellerProductDetail[K]) => {
      setDetail((prev) => ({ ...prev, [key]: value }));
      clearErrorKey(String(key));
      setStatusMessage(null);
    },
    [clearErrorKey, setDetail, setStatusMessage],
  );

  const changeCategory = useCallback(
    (nextCategory: SellerProductCategory) => {
      setDetail((prev) => {
        const subCategories = getSellerSubCategories(nextCategory);
        const keepSub = prev.categoryDetail && subCategories.includes(prev.categoryDetail);
        return { ...prev, category: nextCategory, categoryDetail: keepSub ? prev.categoryDetail : (subCategories[0] ?? null) };
      });
      setFieldErrors({});
      setSummaryErrors([]);
      setStatusMessage(null);
    },
    [setDetail, setFieldErrors, setStatusMessage, setSummaryErrors],
  );

  const updateNoticeField = useCallback(
    (key: string, value: string) => {
      setDetail((prev) => ({ ...prev, noticeInfo: { ...prev.noticeInfo, [key]: value } }));
      clearErrorKey(`notice.${key}`);
    },
    [clearErrorKey, setDetail],
  );

  const updateShippingField = useCallback(
    <K extends keyof SellerShippingPolicy>(key: K, value: SellerShippingPolicy[K]) => {
      setDetail((prev) => ({ ...prev, shippingPolicy: { ...prev.shippingPolicy, [key]: value } }));
      clearErrorKey(String(key));
    },
    [clearErrorKey, setDetail],
  );

  return { clearErrorKey, updateField, changeCategory, updateNoticeField, updateShippingField };
}

export function useProductRegisterForm(productId: string | null) {
  const [detail, setDetail] = useState<SellerProductDetail>(() => createInitialProductDetail());
  const [storeName, setStoreName] = useState("");
  const [badges, setBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [loading, setLoading] = useState(Boolean(productId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summaryErrors, setSummaryErrors] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetchSellerDashboard()
      .then((dashboard) => {
        if (!active) return;
        setStoreName(dashboard.store.storeName);
        setBadges(dashboard.badges);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    fetchSellerProduct(productId)
      .then((fetched) => {
        if (!active) return;
        setDetail(hydrateProductDetail(fetched));
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "상품 정보를 불러오지 못했어요.");
        setLoading(false);
      });
    return () => { active = false; };
  }, [productId, reloadKey]);

  const noticeGroup = useMemo(() => getSellerNoticeGroup(detail.category), [detail.category]);
  const unresolvedCount = useMemo(() => countUnresolvedSpecCells(detail.specCells), [detail.specCells]);
  const fieldUpdaters = useProductFieldUpdaters(setDetail, setFieldErrors, setSummaryErrors, setStatusMessage);
  const collectionActions = useProductCollectionActions(setDetail, fieldUpdaters.clearErrorKey);
  const specActions = useProductSpecActions({
    detail,
    noticeGroup,
    setDetail,
    setExtracting,
    setActionError,
    setStatusMessage,
    clearErrorKey: fieldUpdaters.clearErrorKey,
  });

  const saveProduct = useCallback(
    async (action: SellerProductAction) => {
      setActionError(null);
      setStatusMessage(null);
      setSaving(true);
      const result = await validateAndSubmitProduct(detail, action);
      setSaving(false);

      if (!result.ok) {
        setFieldErrors(result.fieldErrors);
        setSummaryErrors(result.summaryErrors);
        setActionError(result.actionError);
        return false;
      }

      setFieldErrors({});
      setSummaryErrors([]);
      setDetail(result.saved);
      setStatusMessage(result.message);
      return true;
    },
    [detail],
  );

  const retryLoad = useCallback(() => {
    setLoading(Boolean(productId));
    setLoadError(null);
    setReloadKey((prev) => prev + 1);
  }, [productId]);

  return {
    detail,
    storeName,
    badges,
    loading,
    loadError,
    saving,
    extracting,
    noticeGroup,
    unresolvedCount,
    fieldErrors,
    summaryErrors,
    actionError,
    statusMessage,
    ...fieldUpdaters,
    ...collectionActions,
    ...specActions,
    saveProduct,
    retryLoad,
  };
}
