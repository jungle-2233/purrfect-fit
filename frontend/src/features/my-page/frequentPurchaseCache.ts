import { subscribeOrderHistoryChange } from "@/entities/order/orderHistoryChange";
import { getProduct } from "@/entities/product/api";
import { getAuthSnapshot, subscribeAuth } from "@/entities/session/sessionStore";
import { ApiError } from "@/lib/apiClient";
import { fetchMyOrders } from "./api";
import { currentPurchase, readFrequent } from "./frequent";
import type { FrequentPurchase } from "./types";

async function loadItem(item: FrequentPurchase, signal: AbortSignal) {
  try {
    return currentPurchase(item, await getProduct(item.productId, signal));
  } catch (error) {
    signal.throwIfAborted();
    const missing = error instanceof ApiError && error.status === 404;
    return { ...item, brand: "", price: null, status: missing ? "missing" as const : "failed" as const };
  }
}

export type FrequentItem = Awaited<ReturnType<typeof loadItem>>;
type State = { status: "ready"; items: FrequentItem[] } | { status: "loading" | "failed" | "login" };
type Entry = { userId: string; controller: AbortController; state: State; loadedAt: number };

const MAX_AGE_MS = 60_000;
const listeners = new Set<() => void>();
let current: Entry | null = null;
let listening = false;

async function load(signal: AbortSignal): Promise<State> {
  const purchases = await readFrequent(before => fetchMyOrders(before, signal), signal);
  const items: FrequentItem[] = [];
  const batch = 5;
  for (let i = 0; i < purchases.length; i += batch) {
    signal.throwIfAborted();
    items.push(...await Promise.all(purchases.slice(i, i + batch).map(item => loadItem(item, signal))));
  }
  return { status: "ready", items };
}

function publish(entry: Entry | null) {
  current = entry;
  listeners.forEach(listener => listener());
}

function invalidate() {
  if (!current) return;
  current.controller.abort();
  publish(null);
}

export function subscribeFrequentPurchases(listener: () => void) {
  listeners.add(listener);
  if (!listening) {
    listening = true;
    // 화면이 닫혀 있어도 계정 변경과 주문 완료 시 이전 응답을 폐기한다.
    subscribeAuth(() => {
      if (current && getAuthSnapshot().session?.userId !== current.userId) invalidate();
    });
    subscribeOrderHistoryChange(userId => {
      if (current?.userId === userId) invalidate();
    });
  }
  return () => { listeners.delete(listener); };
}

export const getFrequentPurchases = () => current;
export const getServerFrequentPurchases = () => null;

export function loadFrequentPurchases(userId: string) {
  if (getAuthSnapshot().session?.userId !== userId) return;
  if (current?.userId === userId && (current.state.status === "loading" ||
    (current.state.status === "ready" && Date.now() - current.loadedAt < MAX_AGE_MS))) return;

  current?.controller.abort();
  const controller = new AbortController();
  const entry: Entry = { userId, controller, state: { status: "loading" }, loadedAt: 0 };
  publish(entry);
  void load(controller.signal).then(state => {
    if (current?.controller === controller) publish({ ...entry, state, loadedAt: Date.now() });
  }).catch(error => {
    if (current?.controller !== controller) return;
    const login = error instanceof ApiError && error.status === 401;
    publish({ ...entry, state: { status: login ? "login" : "failed" } });
  });
}

export async function retryFrequentItem(userId: string, item: FrequentItem) {
  const entry = current;
  if (item.status !== "failed" || entry?.userId !== userId ||
    entry.state.status !== "ready" || !entry.state.items.includes(item)) return;
  const { controller } = entry;
  try {
    const updated = await loadItem(item, controller.signal);
    const latest = current;
    if (latest?.controller !== controller || latest.state.status !== "ready") return;
    const items = latest.state.items.map(row => row === item ? updated : row);
    publish({ ...latest, state: { status: "ready", items } });
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  }
}
