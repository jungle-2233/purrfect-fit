// 실행: node --test src/features/walk/hooks/useWalks.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

const fakes = {
  "@/components/notifications/inbox": `export const NOTICE_OPENED = "opened";`,
  react: `
    export const useState = (first) => [first, (next) => { if (next?.walks) globalThis.shown = next; }];
    export const useRef = (first) => ({ current: first });
    export const useEffect = (run) => { run(); };
    export const useCallback = (run) => run;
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
    export const fetchWalks = () => new Promise((resolve) => globalThis.reads.push((name) => resolve({ temper: null, walks: [name] })));
    export const joinWalk = async () => { throw new Error("자리가 다 찼어요."); };
    export const reportMember = async () => ({ temper: null, walks: ["신고한 뒤"] });
    export const [blockMember, leaveWalk, saveTemper] = Array(3).fill(() => {});
    export const isRefused = (cause) => cause.message === "자리가 다 찼어요.";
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
  globalThis.shown = null;
  globalThis.reads = [];
  globalThis.window = new EventTarget();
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

/** 종 알림으로 읽기 시작한 것과 신청을 거절당해 다시 읽은 것이 겹친 때. reads는 읽기 시작한 차례대로다. */
for (const [name, isNoticeFirst] of [
  ["거절된 뒤 다시 읽은 목록을 먼저 시작한 알림 조회가 덮지 않는다", true],
  ["알림으로 읽은 목록을 먼저 시작한 거절 뒤 조회가 덮지 않는다", false],
]) test(name, async (t) => {
  t.mock.method(console, "error", () => {});
  const walks = useWalks("pet", "view=apply");
  const openNotice = () => window.dispatchEvent(new Event("opened"));
  if (isNoticeFirst) openNotice();
  const joining = walks.join("walk", () => assert.fail("거절됐다"));
  await new Promise(setImmediate);
  if (!isNoticeFirst) openNotice();
  const [, older, newer] = globalThis.reads; // 맨 앞은 화면을 처음 열 때 읽은 것
  newer("새 목록");
  await new Promise(setImmediate);
  older("옛 목록");
  await joining;
  assert.deepEqual(globalThis.shown.walks, ["새 목록"]);
});

test("친구가 들어와 다시 읽은 목록도 늦게 오면 새 목록을 덮지 않는다", async () => {
  const walks = useWalks("pet", "view=field");
  const cameIn = walks.refresh();
  window.dispatchEvent(new Event("opened"));
  const [, older, newer] = globalThis.reads;
  newer("새 공지");
  await new Promise(setImmediate);
  older("옛 목록");
  await cameIn;
  assert.deepEqual(globalThis.shown.walks, ["새 공지"]);
});

test("신고하는 동안 읽던 옛 목록은 신고한 뒤의 목록을 덮지 않는다", async () => {
  const walks = useWalks("pet", "view=field");
  await walks.report("walk", "member", { reason: "danger", detail: null });
  globalThis.reads[0]("신고하기 전");
  await new Promise(setImmediate);
  assert.deepEqual(globalThis.shown.walks, ["신고한 뒤"]);
});
