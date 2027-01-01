// 실행: node --test src/features/walk/live.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

registerHooks({
  resolve: (name, context, next) => name === "@/lib/apiClient"
    ? { url: `data:text/javascript,${encodeURIComponent("export const socketUrlOf = (path) => `ws://test${path}`;")}`, shortCircuit: true }
    : next(name, context),
});
const { connectWalk } = await import("./live.ts");

const sockets = [];
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 0;
  sent = [];
  constructor(url) { this.url = url; sockets.push(this); }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { this.isClosed = true; }
  hear(message) { this.readyState = 1; this.onmessage({ data: JSON.stringify(message) }); }
  drop(code) { this.readyState = 3; this.onclose({ code }); }
};
const HELLO = { type: "here", me: "a", members: [], plays: [] };
const settled = () => new Promise((resolve) => setImmediate(resolve));

let seen;
const connect = (renewLogin = async () => {}) => connectWalk("walk", { onStatus: (status) => seen.push(status), onMessage: () => {}, renewLogin });
beforeEach(() => { sockets.length = 0; seen = []; });

test("연결되기 전에는 보내지 않고, 연결되면 보낸다", () => {
  const live = connect();
  assert.equal(live.say("안녕"), false);
  assert.equal(sockets[0].url, "ws://test/api/walks/walk/live");
  sockets[0].hear(HELLO);
  assert.equal(live.say("안녕"), true);
  const outfit = { productId: "p", color: null, sizeLabel: "M" };
  assert.equal(live.wear(outfit), true);
  assert.deepEqual(sockets[0].sent, [{ type: "say", text: "안녕" }, { type: "wear", outfit }]);
  assert.deepEqual(seen, ["online"]);
});

test("끊기면 점점 더 쉬었다가 다시 연결하고, 연결되면 처음부터 센다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  connect();
  for (const wait of [1_000, 2_000, 4_000]) {
    const count = sockets.length;
    sockets.at(-1).drop(1006);
    t.mock.timers.tick(wait - 1);
    assert.equal(sockets.length, count);
    t.mock.timers.tick(1);
    assert.equal(sockets.length, count + 1);
  }
  sockets.at(-1).hear(HELLO);
  sockets.at(-1).drop(1006);
  t.mock.timers.tick(1_000);
  assert.equal(sockets.length, 5);
});

test("다른 창에서 열었거나 모임이 끝났으면 다시 연결하지 않는다", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [code, status] of [[4409, "elsewhere"], [4404, "closed"]]) {
    const count = sockets.length;
    connect();
    sockets.at(-1).drop(code);
    t.mock.timers.tick(60_000);
    assert.equal(sockets.length, count + 1);
    assert.equal(seen.at(-1), status);
  }
});

test("로그인이 풀렸으면 새로 받은 뒤 다시 연결하고, 못 받으면 멈춘다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "error", () => {});
  let renewed = 0;
  connect(async () => { renewed++; });
  sockets[0].drop(4401);
  await settled();
  t.mock.timers.tick(1_000);
  assert.deepEqual([renewed, sockets.length], [1, 2]);
  connect(async () => { throw new Error("로그인해 주세요"); });
  sockets.at(-1).drop(4401);
  await settled();
  t.mock.timers.tick(60_000);
  assert.deepEqual([sockets.length, seen.at(-1)], [3, "closed"]);
});

test("화면을 나가면 닫고 다시 연결하지 않는다", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  connect().close();
  assert.ok(sockets[0].isClosed);
  sockets[0].drop(1000);
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 1);
});
