// 실행: node --test src/features/walk/hooks/useWalks.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

const fakes = {
  "@/components/notifications/inbox": `export const NOTICE_OPENED = "opened";`,
  react: `
    export const useState = (first) => [first, () => {}];
    export const useRef = (first) => ({ current: first });
    export const useEffect = () => {};
    export const startTransition = (run) => run();`,
  "../api": `
    const send = async (kind, walkId) => {
      globalThis.sent.push([kind, walkId]);
      if (globalThis.isLost) throw new Error("답을 받지 못했다");
      return { temper: null, walks: [] };
    };
    export const openWalk = (petId, walkId) => send("open", walkId);
    export const cancelWalk = (walkId) => send("cancel", walkId);
    export const sendNotice = (walkId, noticeId) => send("notice", noticeId);
    export const [fetchWalks, joinWalk, leaveWalk, saveTemper] = Array(4).fill(() => {});
    export const isRefused = () => false;
    export const failureText = (cause, text) => text;`,
};
registerHooks({
  resolve: (name, context, next) => name in fakes
    ? { url: `data:text/javascript,${encodeURIComponent(fakes[name])}`, shortCircuit: true }
    : next(name, context),
});
const { useWalks } = await import("./useWalks.ts");

const plan = { startsAt: "2027-01-02T05:00:00.000Z", meetingSpot: "visitor_center", pace: "slow", minutes: 40, capacity: 5, weightLimit: "any", allowsReactive: false };

beforeEach(() => {
  globalThis.sent = [];
  globalThis.isLost = false;
});

test("모임을 취소한 뒤 같은 조건으로 다시 열면 새 번호를 보낸다", async () => {
  const walks = useWalks("pet", "view=new");
  let openedId;
  await walks.open(plan, (walkId) => { openedId = walkId; });
  await walks.cancel(openedId, () => {});
  await walks.open(plan, () => {});
  const [first, cancelled, second] = globalThis.sent.map(([, walkId]) => walkId);
  assert.equal(first, openedId);
  assert.equal(cancelled, openedId);
  assert.notEqual(second, first);
});

test("답을 못 받아 그대로 다시 누르면 같은 번호를 보낸다", async (t) => {
  t.mock.method(console, "error", () => {});
  const walks = useWalks("pet", "view=new");
  globalThis.isLost = true;
  await walks.open(plan, () => assert.fail("열리지 않았다"));
  globalThis.isLost = false;
  await walks.open(plan, () => {});
  const [first, second] = globalThis.sent.map(([, walkId]) => walkId);
  assert.equal(second, first);
});

test("공지는 답을 못 받았을 때만 같은 번호로 다시 보낸다", async (t) => {
  t.mock.method(console, "error", () => {});
  const walks = useWalks("pet", "view=field");
  globalThis.isLost = true;
  await walks.notify("walk", "5분 늦어요", () => assert.fail("보내지 못했다"));
  globalThis.isLost = false;
  await walks.notify("walk", "5분 늦어요", () => {});
  await walks.notify("walk", "5분 늦어요", () => {});
  const [lost, again, next] = globalThis.sent.map(([, noticeId]) => noticeId);
  assert.equal(again, lost);
  assert.notEqual(next, again);
});
