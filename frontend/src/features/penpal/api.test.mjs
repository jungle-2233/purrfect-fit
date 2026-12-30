// 실행: node --test src/features/penpal/api.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/"와 확장자 없는 주소를 몰라서 .ts 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { blockPenpal, endPenpal, fetchPenpal, joinPenpal, redrawPenpal, reportPenpal, sendFirstLetter, sendReply } = await import("./api.ts");

const names = ({ threads }) => threads.map(({ dog }) => dog.name);

test("내가 끝낸 펜팔은 편지함에서 사라지고 다시 만나지 않는다", async () => {
  const { drawn } = await joinPenpal();
  const met = drawn.dog;
  const sent = await sendFirstLetter(met.petId, { letterId: "1", body: "안녕하세요" }, "콩이");
  assert.deepEqual(names(sent), [met.name, "보리", "초코", "호두"]);

  await assert.rejects(sendReply("example-penpal-hodu", { letterId: "2", body: "답장" }), "끝난 펜팔에는 답장할 수 없다");
  await assert.rejects(reportPenpal("example-penpal-bori", { reason: "other", detail: "  " }), "직접 쓰는 이유는 비울 수 없다");
  assert.equal(names(await fetchPenpal()).length, 4);

  await endPenpal(sent.threads[0].penpalId);
  await blockPenpal("example-penpal-choco");
  await reportPenpal("example-penpal-bori", { reason: "spam", detail: null });
  assert.deepEqual(names(await reportPenpal("example-penpal-hodu", { reason: "other", detail: "불편했어요" })), []);
  await assert.rejects(endPenpal("example-penpal-bori"));

  for (let i = 0; i < 3; i += 1) assert.notEqual((await redrawPenpal()).drawn.dog.petId, met.petId);
});
