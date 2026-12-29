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

test("충돌 상태를 보존하고 끊긴 스트림을 재전송하지 않는다", async (t) => {
  const responses = [frame({ kind: "error", status: 409, detail: "충돌" }), frame({ kind: "catalogChecked" })];
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(responses.shift(), {
    headers: { "content-type": "text/event-stream" },
  }));
  await assert.rejects(send(() => {}), { status: 409 });
  await assert.rejects(send(() => {}));
  assert.equal(fetch.mock.callCount(), 2);
});
