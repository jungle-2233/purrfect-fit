"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import {
  confirmSellerOrder,
  deliverSellerOrder,
  fetchSellerDashboard,
  fetchSellerOrders,
  shipSellerOrder,
} from "../api";
import type {
  SellerDashboardBadges,
  SellerOrder,
  SellerOrderCounts,
  SellerOrderStatus,
} from "../types";

export type SellerOrderTab = "all" | SellerOrderStatus;

function computeOrderCounts(orders: readonly SellerOrder[]): SellerOrderCounts {
  const counts: SellerOrderCounts = { all: orders.length, new: 0, preparing: 0, shipping: 0, delivered: 0 };
  for (const order of orders) {
    counts[order.status] += 1;
  }
  return counts;
}

function useOrderFulfillmentActions(params: {
  setOrders: Dispatch<SetStateAction<SellerOrder[]>>;
  setRowErrors: Dispatch<SetStateAction<Record<string, string>>>;
  setActionMessage: Dispatch<SetStateAction<string | null>>;
  setBusyOrderId: Dispatch<SetStateAction<string | null>>;
}) {
  const { setOrders, setRowErrors, setActionMessage, setBusyOrderId } = params;

  const clearRowError = useCallback(
    (orderId: string) => {
      setRowErrors((prev) => {
        if (!(orderId in prev)) return prev;
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    },
    [setRowErrors],
  );

  const applyUpdatedOrder = useCallback(
    (updatedOrder: SellerOrder, message: string) => {
      setOrders((prev) => prev.map((item) => (item.orderId === updatedOrder.orderId ? updatedOrder : item)));
      setActionMessage(message);
    },
    [setActionMessage, setOrders],
  );

  const handleConfirmOrder = useCallback(
    async (orderId: string) => {
      clearRowError(orderId);
      setActionMessage(null);
      setBusyOrderId(orderId);
      try {
        const updated = await confirmSellerOrder(orderId);
        applyUpdatedOrder(updated, `주문(${updated.orderCode}) 발주 확인을 완료했어요.`);
      } catch (err: unknown) {
        setRowErrors((prev) => ({
          ...prev,
          [orderId]: err instanceof Error ? err.message : "발주 확인 처리에 실패했어요.",
        }));
      } finally {
        setBusyOrderId(null);
      }
    },
    [applyUpdatedOrder, clearRowError, setActionMessage, setBusyOrderId, setRowErrors],
  );

  const handleShipOrder = useCallback(
    async (orderId: string, carrier: string, trackingNumber: string) => {
      const trimmedCarrier = carrier.trim();
      const trimmedTracking = trackingNumber.trim();
      if (!trimmedCarrier || !trimmedTracking) {
        setRowErrors((prev) => ({ ...prev, [orderId]: "택배사와 송장번호를 모두 입력해 주세요." }));
        return false;
      }

      clearRowError(orderId);
      setActionMessage(null);
      setBusyOrderId(orderId);
      try {
        const updated = await shipSellerOrder(orderId, {
          carrier: trimmedCarrier,
          trackingNumber: trimmedTracking,
        });
        applyUpdatedOrder(updated, `주문(${updated.orderCode}) 발송 처리를 완료했어요.`);
        return true;
      } catch (err: unknown) {
        setRowErrors((prev) => ({
          ...prev,
          [orderId]: err instanceof Error ? err.message : "발송 처리에 실패했어요.",
        }));
        return false;
      } finally {
        setBusyOrderId(null);
      }
    },
    [applyUpdatedOrder, clearRowError, setActionMessage, setBusyOrderId, setRowErrors],
  );

  const handleDeliverOrder = useCallback(
    async (orderId: string) => {
      clearRowError(orderId);
      setActionMessage(null);
      setBusyOrderId(orderId);
      try {
        const updated = await deliverSellerOrder(orderId);
        applyUpdatedOrder(updated, `주문(${updated.orderCode}) 배송 완료 처리를 완료했어요.`);
      } catch (err: unknown) {
        setRowErrors((prev) => ({
          ...prev,
          [orderId]: err instanceof Error ? err.message : "배송 완료 처리에 실패했어요.",
        }));
      } finally {
        setBusyOrderId(null);
      }
    },
    [applyUpdatedOrder, clearRowError, setActionMessage, setBusyOrderId, setRowErrors],
  );

  return { clearRowError, handleConfirmOrder, handleShipOrder, handleDeliverOrder };
}

export function useSellerOrders() {
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [storeName, setStoreName] = useState("");
  const [baseBadges, setBaseBadges] = useState<Partial<SellerDashboardBadges>>({});
  const [statusTab, setStatusTab] = useState<SellerOrderTab>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([fetchSellerOrders(), fetchSellerDashboard().catch(() => null)])
      .then(([ordersRes, dashboardRes]) => {
        if (!active) return;
        setOrders(ordersRes.orders);
        if (dashboardRes) {
          setStoreName(dashboardRes.store.storeName);
          setBaseBadges(dashboardRes.badges);
        }
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "주문 목록을 불러오지 못했어요.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const counts = useMemo(() => computeOrderCounts(orders), [orders]);
  const badges = useMemo<Partial<SellerDashboardBadges>>(
    () => ({ ...baseBadges, pendingOrders: counts.new, preparingOrders: counts.preparing }),
    [baseBadges, counts.new, counts.preparing],
  );

  const filteredOrders = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusTab !== "all" && order.status !== statusTab) return false;
      if (!normalized) return true;
      return (
        order.orderCode.toLowerCase().includes(normalized) ||
        order.recipientName.toLowerCase().includes(normalized) ||
        order.items.some((item) => item.name.toLowerCase().includes(normalized))
      );
    });
  }, [orders, query, statusTab]);

  const actions = useOrderFulfillmentActions({ setOrders, setRowErrors, setActionMessage, setBusyOrderId });

  const retryLoad = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadKey((prev) => prev + 1);
  }, []);

  return {
    orders: filteredOrders,
    counts,
    storeName,
    badges,
    statusTab,
    setStatusTab,
    query,
    setQuery,
    loading,
    loadError,
    busyOrderId,
    rowErrors,
    actionMessage,
    retryLoad,
    ...actions,
  };
}
