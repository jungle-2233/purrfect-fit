import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(name, ctx, next) {
    if (name === "@/lib/apiClient") return next(new URL("../../lib/apiClient.ts", import.meta.url).href, ctx);
    return next(name, ctx);
  },
});
const { sendShoppingTurn } = await import("./shoppingApi.ts");
const frame = (event) => `data: ${JSON.stringify(event)}\r\n\r\n`;
const send = (progress) => sendShoppingTurn("p", "조끼", new AbortController().signal, undefined, undefined, progress);

test("현재 위치를 함께 보내면 이번 채팅 요청에만 좌표를 전달한다", async (t) => {
  const location = { latitude: 37, longitude: 127 };
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({});
  });
  const signal = new AbortController().signal;
  await sendShoppingTurn("p", "미용실", signal, "s", undefined, undefined, undefined, undefined, undefined, location);
  await sendShoppingTurn("p", "패딩", signal, "s");
  assert.deepEqual(bodies.map(body => body.placeSearchLocation), [location, undefined]);
});

test("입혀 본 사이즈는 다음 발화에만 전달하고 구매 선택으로 보내지 않는다", async (t) => {
  const preview = { productId: "coat", sizeLabel: "M" };
  t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), { petId: "p", sessionId: "s", message: "38cm", preview });
    return Response.json({});
  });
  await sendShoppingTurn("p", "38cm", new AbortController().signal, "s", undefined, undefined, preview);
});

test("직접 고른 상품과 세션을 보존하고 기존 JSON 응답도 한 번에 읽는다", async (t) => {
  const selection = { key: "stock", productId: "a" };
  const fetch = t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.equal(new Headers(init.headers).get("Accept"), "text/event-stream");
    assert.deepEqual(JSON.parse(init.body), { petId: "p", sessionId: "s", message: "선택", selection });
    return Response.json({ reply: "선택했어요" });
  });
  const answer = await sendShoppingTurn("p", "선택", new AbortController().signal, "s", selection, assert.fail);
  assert.equal(answer.reply, "선택했어요");
  assert.equal(fetch.mock.callCount(), 1);
});

test("분할된 한글과 여러 이벤트를 읽고 진행 표시 뒤 최종 답변을 받는다", async (t) => {
  let writer;
  const body = new ReadableStream({ start(controller) { writer = controller; } });
  t.mock.method(globalThis, "fetch", async () => new Response(body, { headers: { "content-type": "text/event-stream" } }));
  const progress = [];
  const result = send((kind) => progress.push(kind));
  const bytes = new TextEncoder().encode(frame({ kind: "changeChecked" }) + frame({ kind: "catalogChecked" }) +
    frame({ kind: "final", answer: { petId: "p", sessionId: "s", reply: "안녕" } }));
  writer.enqueue(bytes.slice(0, -8));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(progress, ["changeChecked", "catalogChecked"]);
  writer.enqueue(bytes.slice(-8));
  writer.close();
  assert.equal((await result).reply, "안녕");
});

test("확인한 변화와 품목별 후보 수를 전달하고 잘못된 결과는 건너뛴다", async (t) => {
  const events = [
    { kind: "changeChecked", target: "콩이의 체중 변화" },
    { kind: "catalogChecked", target: "패딩", count: 3 },
    { kind: "catalogChecked", target: "사료", count: 2 },
    { kind: "catalogChecked", target: "담요", count: 1 },
  ];
  const body = [...events, { kind: "catalogChecked", target: "간식", count: 0 },
    { kind: "catalogChecked", target: "간식" }, { kind: "final", answer: { reply: "완료" } },
  ].map(frame).join("");
  t.mock.method(globalThis, "fetch", async () => new Response(body, {
    headers: { "content-type": "text/event-stream" },
  }));
  const progress = [];
  assert.equal((await send(event => progress.push(event))).reply, "완료");
  assert.deepEqual(progress, events);
});

test("준비 안내와 조회된 표는 최종 답변이 오기 전에 전달한다", async (t) => {
  let writer;
  const body = new ReadableStream({ start(controller) { writer = controller; } });
  t.mock.method(globalThis, "fetch", async () => new Response(body, { headers: { "content-type": "text/event-stream" } }));
  const updates = [];
  const pending = send(event => updates.push(event));
  const intro = { kind: "guidance", text: "물과 사료를 챙기세요." };
  const preview = { kind: "tablePreview", petId: "p", sessionId: "s", table: [
    { key: "request:1", label: "물그릇", cards: [], selectedIds: [], quantity: 1 },
  ] };
  writer.enqueue(new TextEncoder().encode(frame(intro) + frame(preview)));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(updates, [intro, preview]);
  writer.enqueue(new TextEncoder().encode(frame({ kind: "final", answer: { reply: "완료" } })));
  writer.close();
  assert.equal((await pending).reply, "완료");
});

test("충돌 상태를 보존하고 끊긴 스트림을 재전송하지 않는다", async (t) => {
  const responses = [frame({ kind: "error", status: 409, detail: "충돌" }), frame({ kind: "catalogChecked" })];
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(responses.shift(), {
    headers: { "content-type": "text/event-stream" },
  }));
  await assert.rejects(send(() => {}), { status: 409 });
  await assert.rejects(send(() => {}));
  assert.equal(fetch.mock.callCount(), 2);
});
