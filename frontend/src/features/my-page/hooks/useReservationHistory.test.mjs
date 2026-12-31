import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const path = "/my-page/reservations/r1";
const mocks = {
  react: `
    export const useCallback = fn => fn;
    export const useRef = current => ({ current });
    export const useState = initial => globalThis.slot(initial);
    export const useEffect = fn => globalThis.effects.push(fn);
  `,
  "next/navigation": `
    export const usePathname = () => "${path}";
    export const useRouter = () => ({ push: href => globalThis.routes.push(href) });
  `,
  "@/lib/apiClient": "export class ApiError extends Error {} export const apiRequest = async () => ({ readAt: 'now' });",
  "../reservations": "export const cancelReservation = () => {};",
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) {
      return { url: "data:text/javascript," + encodeURIComponent(mocks[name]), shortCircuit: true };
    }
    if (name === "@/components/notifications/inbox" || name === "./inbox") {
      return { url: new URL("../../../components/notifications/inbox.ts", import.meta.url).href, shortCircuit: true };
    }
    return next(name, context);
  },
});
const { NOTICE_OPENED } = await import("../../../components/notifications/inbox.ts");
const { useInbox } = await import("../../../components/notifications/useInbox.ts");
const { useReservationHistory } = await import("./useReservationHistory.ts");

for (const result of [
  { status: "confirmed", canCancel: true },
  { status: "rejected", canCancel: false, rejectionReason: "일정 마감" },
]) {
  test(`같은 예약의 알림을 열면 승인 대기 대신 ${result.status} 상세를 다시 읽는다`, async () => {
    globalThis.window = new EventTarget();
    const opened = [];
    window.addEventListener(NOTICE_OPENED, event => opened.push(event.detail));
    globalThis.routes = [];
    globalThis.effects = [];
    const slots = [];
    globalThis.slot = initial => {
      const i = slots.push(initial) - 1;
      return [initial, value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    };
    let server = { status: "pending", canCancel: true };
    useReservationHistory(async () => server, "r1");
    const [load, listen] = globalThis.effects;
    const abort = load();
    const unsubscribe = listen();
    const inbox = useInbox(true);
    await Promise.resolve();
    assert.equal(slots[0].status, "pending");
    server = result;
    const open = (link, readAt) => inbox.open({ id: "n", link, readAt }, () => {});
    await open("/my-page/reservations/r2", "now");
    assert.equal(slots[2], 0);
    await open(path, null);
    assert.equal(slots[0], undefined);
    assert.equal(slots[2], 1);
    abort();
    const cleanup = load();
    await Promise.resolve();
    assert.deepEqual(slots[0], result);
    await open(path, "now");
    assert.equal(slots[2], 2);
    unsubscribe();
    cleanup();
    await open(path, "now");
    assert.equal(slots[2], 2);
    assert.equal(globalThis.routes.at(-1), path);
    assert.deepEqual(opened, [undefined, path, path, path], "알림 한 번당 열기 이벤트 한 건");
  });
}
