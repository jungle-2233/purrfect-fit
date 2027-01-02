"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ApiError } from "@/lib/apiClient";
import { fetchSellerDashboard } from "../api";
import {
  confirmSellerOrder,
  deliverSellerOrder,
  fetchSellerOrders,
  notifySellerOrderDelay,
  shipSellerOrder,
  updateSellerOrderTracking,
} from "../ordersApi";
import { ORDERS_PAGE_SIZE, validateTrackingInput } from "../ordersConstants";
import type { DelayReason, SellerOrder, SellerOrderCounts, SellerOrderStatus, ShipmentSelector } from "../ordersTypes";
import type { SellerDashboardBadges } from "../types";

export type SellerOrderTab = "all" | SellerOrderStatus;

const EMPTY_COUNTS: SellerOrderCounts = { all: 0, new: 0, preparing: 0, shipping: 0, delivered: 0 };

function removeOrderError(prev: Record<string, string>, orderId: string): Record<string, string> {
  if (!(orderId in prev)) return prev;
  const next = { ...prev };
  delete next[orderId];
  return next;
}

function useOrderFulfillmentActions(params: {
  reloadOrders: () => void;
  setRowErrors: Dispatch<SetStateAction<Record<string, string>>>;
  setActionMessage: Dispatch<SetStateAction<string | null>>;
  setBusyOrderId: Dispatch<SetStateAction<string | null>>;
}) {
  const { reloadOrders, setRowErrors, setActionMessage, setBusyOrderId } = params;

  const clearRowError = useCallback((orderId: string) => {
    setRowErrors((prev) => removeOrderError(prev, orderId));
  }, [setRowErrors]);

  const setRowError = useCallback((orderId: string, message: string) => {
    setRowErrors((prev) => ({ ...prev, [orderId]: message }));
  }, [setRowErrors]);

  const runOrderAction = useCallback(
    async (
      orderId: string,
      action: () => Promise<SellerOrder>,
      buildMessage: (updated: SellerOrder) => string,
      fallbackError: string,
    ): Promise<boolean> => {
      clearRowError(orderId);
      setActionMessage(null);
      setBusyOrderId(orderId);
      try {
        const updated = await action();
        setActionMessage(buildMessage(updated));
        reloadOrders();
        return true;
      } catch (err: unknown) {
        setRowError(orderId, err instanceof Error ? err.message : fallbackError);
        if (err instanceof ApiError && err.status === 409) reloadOrders();
        return false;
      } finally {
        setBusyOrderId(null);
      }
    },
    [clearRowError, reloadOrders, setActionMessage, setBusyOrderId, setRowError],
  );

  const handleConfirmOrder = useCallback(
    (orderId: string) =>
      runOrderAction(
        orderId,
        () => confirmSellerOrder(orderId),
        (updated) => `주문(${updated.orderCode}) 발주 확인을 완료했어요.`,
        "발주 확인 처리에 실패했어요.",
      ),
    [runOrderAction],
  );

  const handleShipOrder = useCallback(
    async (orderId: string, carrier: string, trackingNumber: string) => {
      const message = validateTrackingInput(carrier, trackingNumber);
      if (message) {
        setRowError(orderId, message);
        return false;
      }
      return runOrderAction(
        orderId,
        () => shipSellerOrder(orderId, { carrier: carrier.trim(), trackingNumber: trackingNumber.trim() }),
        (updated) => `주문(${updated.orderCode}) 발송 처리를 완료했어요.`,
        "발송 처리에 실패했어요.",
      );
    },
    [runOrderAction, setRowError],
  );

  const handleUpdateTracking = useCallback(
    async (orderId: string, shipment: ShipmentSelector, carrier: string, trackingNumber: string) => {
      const message = validateTrackingInput(carrier, trackingNumber);
      if (message) {
        setRowError(orderId, message);
        return false;
      }
      return runOrderAction(
        orderId,
        () => updateSellerOrderTracking(orderId, {
          shipment,
          carrier: carrier.trim(),
          trackingNumber: trackingNumber.trim(),
        }),
        (updated) => `주문(${updated.orderCode}) 송장 정보를 수정했어요.`,
        "송장 정보 수정에 실패했어요.",
      );
    },
    [runOrderAction, setRowError],
  );

  const handleDeliverOrder = useCallback(
    (orderId: string, shipment: ShipmentSelector) =>
      runOrderAction(
        orderId,
        () => deliverSellerOrder(orderId, shipment),
        (updated) => `주문(${updated.orderCode}) 배송 완료 처리를 완료했어요.`,
        "배송 완료 처리에 실패했어요.",
      ),
    [runOrderAction],
  );

  const handleNotifyDelay = useCallback(
    (orderId: string, shipDate: string, reason: DelayReason) =>
      runOrderAction(
        orderId,
        () => notifySellerOrderDelay(orderId, shipDate, reason),
        (updated) => `주문(${updated.orderCode}) 구매자에게 발송 지연을 알렸어요.`,
        "발송 지연을 알리지 못했어요.",
      ),
    [runOrderAction],
  );

  return {
    handleNotifyDelay,
    clearRowError,
    setRowError,
    handleConfirmOrder,
    handleShipOrder,
    handleUpdateTracking,
    handleDeliverOrder,
  };
}

export function useSellerOrders() {
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [counts, setCounts] = useState<SellerOrderCounts>(EMPTY_COUNTS);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [storeName, setStoreName] = useState("");
  const [badges, setBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [statusTab, setStatusTabState] = useState<SellerOrderTab>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const hasLoadedRef = useRef(false);
  const dashboardReloadKey = useRef(-1);
  const debouncedQueryRef = useRef("");

  const setStatusTab = useCallback((next: SellerOrderTab) => {
    setStatusTabState(next);
    setPage(1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = query.trim();
      if (debouncedQueryRef.current !== trimmed) {
        debouncedQueryRef.current = trimmed;
        setDebouncedQuery(trimmed);
        setPage(1);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadDashboardMeta = useCallback(() => fetchSellerDashboard().catch(() => null), []);

  useEffect(() => {
    let active = true;
    const offset = (page - 1) * ORDERS_PAGE_SIZE;

    const load = async () => {
      if (hasLoadedRef.current) setIsRefreshing(true);
      try {
        const [ordersRes, dashboardRes] = await Promise.all([
          fetchSellerOrders({ status: statusTab, q: debouncedQuery, limit: ORDERS_PAGE_SIZE, offset }),
          dashboardReloadKey.current !== reloadKey ? loadDashboardMeta() : Promise.resolve(null),
        ]);
        if (!active) return;

        hasLoadedRef.current = true;
        setOrders(ordersRes.orders);
        setCounts(ordersRes.counts);
        setTotalCount(ordersRes.totalCount);
        if (dashboardRes) {
          dashboardReloadKey.current = reloadKey;
          setStoreName(dashboardRes.store.storeName);
          setBadges(dashboardRes.badges);
        }
        setLoadError(null);
        setPage(Math.min(page, Math.max(1, Math.ceil(ordersRes.totalCount / ORDERS_PAGE_SIZE))));
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "주문 목록을 불러오지 못했어요.");
      } finally {
        if (active) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    void load();
    return () => { active = false; };
  }, [statusTab, debouncedQuery, page, reloadKey, loadDashboardMeta]);

  const reloadOrders = useCallback(() => {
    if (!hasLoadedRef.current) setLoading(true);
    else setIsRefreshing(true);
    setLoadError(null);
    setReloadKey((prev) => prev + 1);
  }, []);

  const actions = useOrderFulfillmentActions({
    reloadOrders,
    setRowErrors,
    setActionMessage,
    setBusyOrderId,
  });

  const totalPages = Math.max(1, Math.ceil(totalCount / ORDERS_PAGE_SIZE));

  return {
    orders,
    counts,
    totalCount,
    page,
    totalPages,
    setPage,
    debouncedQuery,
    storeName,
    badges,
    statusTab,
    setStatusTab,
    query,
    setQuery,
    loading,
    isRefreshing,
    loadError,
    busyOrderId,
    rowErrors,
    actionMessage,
    reloadOrders,
    ...actions,
  };
}
