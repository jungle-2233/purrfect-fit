// 실행: node --test src/features/seller/recordApi.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { polishMemo, sendRecord } = await import("./recordApi.ts");

const draft = { photos: ["data:image/jpeg;base64,YQ=="], checks: ["bath", "nails"], memo: "잘했어요", specialNote: "귀에 상처" };

function answer(...responses) {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), ...options });
    return responses.shift();
  };
  return requests;
}

test("사진과 글을 form 하나로 보낸다", async () => {
  const requests = answer(Response.json({}, { status: 201 }));
  await sendRecord("r1", draft);
  const [request] = requests;
  assert.ok(request.url.endsWith("/api/seller/reservations/r1/record"));
  assert.deepEqual(request.body.getAll("checks"), ["bath", "nails"]);
  assert.equal(request.body.get("specialNote"), "귀에 상처");
  assert.equal(request.body.getAll("files").length, 1);
});

test("이미 저장된 기록이 있을 때만 409를 성공으로 본다", async () => {
  const conflict = () => Response.json({ detail: "이미 보냈어요" }, { status: 409 });
  answer(conflict(), Response.json({ record: {}, canWrite: false }));
  await sendRecord("r1", draft);
  answer(conflict(), Response.json({ record: null, canWrite: false }));
  await assert.rejects(sendRecord("r1", draft), /이미 보냈어요/);
});

test("다듬기에는 메모만 보낸다", async () => {
  const requests = answer(Response.json({ memo: "다듬은 글" }));
  assert.equal(await polishMemo("r1", "글"), "다듬은 글");
  assert.equal(requests[0].body, JSON.stringify({ memo: "글" }));
});
