import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const SRC = new URL("../../../", import.meta.url);
const LINK = `
  import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
  export default ({ href, children }) => createElement("a", { href }, children);
`;
registerHooks({
  resolve(name, context, next) {
    if (name === "next/link") return { url: `data:text/javascript,${encodeURIComponent(LINK)}`, shortCircuit: true };
    const isOurs = name.startsWith("@/") || (name.startsWith(".") && context.parentURL?.startsWith(SRC.href));
    if (!isOurs) return next(name, context);
    const base = name.startsWith("@/") ? new URL(name.slice(2), SRC) : new URL(name, context.parentURL);
    const found = ["", ".ts", ".tsx"].map((end) => new URL(base.href + end)).find((url) => existsSync(url));
    return { url: found.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { createChangesStore, pickedOf } = await import("./changesStore.ts");
const { titleOf } = await import("./changeText.ts");
const { checkMeasure } = await import("./checkMeasure.ts");
const { ChangeRow } = await import("./ChangeRow.tsx");
const { allergyKeyOf, checkPurchases } = await import("./purchaseCheck.ts");
const { PurchaseCard } = await import("./PurchaseAlert.tsx");

const TALK = { petId: "kong", sessionId: "talk" };
const row = (changeId, values) => ({
  changeId, sessionId: "talk", kind: "allergy", before: null, value: null, name: null,
  quote: "말", happenedOn: null, createdAt: "", isSaved: false, ...values,
});
const chicken = row("a", { name: "닭" });
const chest = row("c", { kind: "chest_cm", before: 40, value: 38, happenedOn: "2026-12-29" });
const loss = row("w", { kind: "weight_loss" });

let calls, answers, savedCount;
beforeEach(() => {
  calls = [];
  answers = [];
  savedCount = 0;
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    calls.push({ to: `${method} ${url}`, body: body && JSON.parse(body) });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    const [status, data] = answer;
    return new Response(JSON.stringify(data), { status });
  };
});
const list = (changes, remeasure = []) => [200, { changes, remeasure }];

async function open(...first) {
  answers.push(list(...first));
  const store = createChangesStore(TALK, () => savedCount++);
  await store.load();
  calls.length = 0;
  return store;
}

test("실측 정정은 직전 표시값을 유지하고 저장 충돌은 프로필 값으로 검사한다", async () => {
  const store = await open([chest]);
  const corrected = { ...chest, changeId: "next", value: 39 };
  assert.equal(titleOf(store.getState().rows[0]), "가슴둘레 40cm → 38cm");
  for (let i = 0; i < 2; i++) {
    answers.push(list([corrected]));
    await store.load();
    assert.equal(titleOf(store.getState().rows[0]), "가슴둘레 38cm → 39cm");
  }
  answers.push([200, [{ changeId: "next", status: "saved", message: null }]],
    list([{ ...corrected, isSaved: true, before: null }]));
  await store.save();
  assert.deepEqual(calls.find(call => call.to.startsWith("POST")).body.changes, [{ changeId: "next", before: 40 }]);
  assert.equal(titleOf(store.getState().rows[0]), "가슴둘레 39cm");
});

test("새로고침으로 직전 화면 값이 없으면 현재 프로필과 미저장 실측을 비교한다", async () => {
  const restored = await open([{ ...chest, changeId: "next", value: 39 }]);
  assert.equal(titleOf(restored.getState().rows[0]), "가슴둘레 40cm → 39cm");
});

test("체크한 항목만 보여 준 프로필 값과 함께 저장한다", async () => {
  const store = await open([chicken, chest, loss]);
  store.toggle("c");
  store.toggle("w");
  answers.push([200, [{ changeId: "a", status: "saved", message: null }]], list([{ ...chicken, isSaved: true }, chest, loss]));
  assert.equal(await store.save(), true);
  assert.deepEqual(calls[0], {
    to: "POST /api/pets/kong/changes/save",
    body: { sessionId: "talk", changes: [{ changeId: "a", before: null }] },
  });
  assert.equal(savedCount, 1);
  assert.deepEqual(store.getState().rows.map(({ isSaved }) => isSaved), [true, false, false]);
  assert.deepEqual(pickedOf(store.getState()), []); // 체크를 푼 것은 그대로 풀려 있다
});

test("일부만 실패하면 그 항목에만 이유를 남기고 목록에서 빼지 않는다", async () => {
  const store = await open([chicken, chest]);
  const reason = "그 사이 프로필이 바뀌었어요. 지금 값을 확인해 주세요.";
  answers.push(
    [200, [{ changeId: "a", status: "saved", message: null }, { changeId: "c", status: "failed", message: reason }]],
    list([{ ...chicken, isSaved: true }, { ...chest, before: 41 }]),
  );
  await store.save();
  const { rows, failures } = store.getState();
  assert.deepEqual(failures, { c: reason });
  assert.equal(titleOf(rows[1]), "가슴둘레 41cm → 38cm"); // 바뀐 프로필 값으로 다시 묻는다
  assert.deepEqual(pickedOf(store.getState()).map(({ changeId }) => changeId), ["c"]);
});

test("저장 뒤 목록을 못 읽어도 저장 결과는 보여 준다", async () => {
  const store = await open([chicken]);
  answers.push([200, [{ changeId: "a", status: "saved", message: null }]], new TypeError("끊김"));
  assert.equal(await store.save(), true);
  assert.equal(store.getState().rows[0].isSaved, true);
  assert.equal(store.getState().error, null);
});

test("저장 응답이 끊기면 실제 목록을 확인하고, 저장되지 않았으면 실패로 알린다", async () => {
  const done = await open([chicken]);
  answers.push(new TypeError("끊김"), list([{ ...chicken, isSaved: true }]));
  assert.equal(await done.save(), true);
  assert.equal(savedCount, 1);

  const lost = await open([chicken]);
  answers.push(new TypeError("끊김"), list([chicken]));
  assert.equal(await lost.save(), false);
  assert.match(lost.getState().error, /연결하지 못했어요/);
  assert.equal(lost.getState().rows.length, 1);
  assert.equal(savedCount, 1);
});

test("실측값은 잰 날짜와 함께 보내고, 재측정 안내는 서버의 답으로만 끝낸다", async () => {
  const store = await open([loss], ["chest_cm"]);
  const measurement = { kind: "chest_cm", value: 38, happenedOn: "2026-12-01", quote: "직접 입력" };
  answers.push([201, { changes: [loss, chest], remeasure: ["chest_cm"] }]);
  assert.equal(await store.measure(measurement), true);
  assert.deepEqual(calls[0], { to: "POST /api/pets/kong/changes", body: { sessionId: "talk", ...measurement } });
  assert.deepEqual(store.getState().remeasure, ["chest_cm"]);
  assert.equal(savedCount, 0); // 프로필에는 저장하지 않았다

  answers.push([201, { changes: [loss, chest], remeasure: [] }]);
  await store.measure({ ...measurement, happenedOn: "2026-12-29" });
  assert.deepEqual(store.getState().remeasure, []);
});

test("알레르기 제한은 확인했을 때만 풀고, 서버가 거절하면 그대로 남긴다", async () => {
  const store = await open([chicken]);
  answers.push([409, { detail: "알레르기 제한을 풀려면 보호자의 확인이 필요합니다." }]);
  assert.equal(await store.undo("a", false), false);
  assert.equal(calls[0].body.releaseAllergy, false);
  assert.equal(store.getState().rows.length, 1);
  assert.match(store.getState().error, /보호자의 확인/);

  answers.push(list([]));
  assert.equal(await store.undo("a", true), true);
  assert.deepEqual(calls[1], { to: "POST /api/pets/kong/changes/a/void", body: { sessionId: "talk", releaseAllergy: true } });
  assert.deepEqual([store.getState().rows, store.getState().error], [[], null]);
});

test("늦게 온 조회 결과가 방금 바로잡은 목록을 덮어쓰지 않는다", async () => {
  const store = await open([chicken]);
  let late;
  const reply = globalThis.fetch;
  globalThis.fetch = () => new Promise((resolve) => { late = resolve; });
  const loading = store.load();
  globalThis.fetch = reply;
  answers.push(list([]));
  await store.undo("a", true);
  late(new Response(JSON.stringify({ changes: [chicken], remeasure: [] })));
  await loading;
  assert.deepEqual(store.getState().rows, []);
});

test("처리하는 동안 다시 누르면 요청을 또 보내지 않는다", async () => {
  const store = await open([chicken]);
  answers.push([200, [{ changeId: "a", status: "saved", message: null }]], list([{ ...chicken, isSaved: true }]));
  assert.deepEqual(await Promise.all([store.save(), store.save()]), [true, false]);
  assert.equal(calls.filter(({ to }) => to.endsWith("/save")).length, 1);
});

test("처음 불러오지 못하면 실패를 알리고, 보여 주던 목록은 지우지 않는다", async () => {
  const broken = createChangesStore(TALK, () => {});
  answers.push(new TypeError("끊김"));
  await broken.load();
  assert.equal(broken.getState().status, "failed");

  const store = await open([chicken]);
  answers.push([503, { detail: "잠시 후" }]);
  await store.load();
  assert.deepEqual([store.getState().status, store.getState().rows.length], ["ready", 1]);
});

test("다른 대화에서 저장한 것은 빼고, 같은 항목은 마지막 것만 보여 준다", async () => {
  const store = await open([{ ...chicken, sessionId: "old", isSaved: true }, { ...chest, changeId: "c0", isSaved: true }, chest]);
  assert.deepEqual(store.getState().rows.map(({ changeId }) => changeId), ["c"]);
});

test("실측값과 잰 날짜를 모두 확인한다", () => {
  const check = (value, date) => checkMeasure(value, date, "2026-12-29", "가슴둘레");
  assert.deepEqual(check("38.5", "2026-12-29"), { value: undefined, date: undefined });
  assert.ok(check("", "2026-12-29").value && check("0", "2026-12-29").value && check("38cm", "2026-12-29").value);
  assert.ok(check("38", "").date && check("38", "2026-12-30").date);
});

test("저장하지 못한 줄은 이유와 함께 이번 대화에는 계속 쓰인다고 알린다", () => {
  const render = (change, failure) => renderToStaticMarkup(createElement(ChangeRow, { change, failure, isPicked: true, isBusy: false }));
  const failed = render(chicken, "잠시 후 다시 시도해 주세요.");
  assert.match(failed, /프로필에 저장하지 못했어요.*잠시 후 다시 시도해 주세요.*이번 대화에서는 계속/);
  assert.match(failed, /checkbox/); // 다시 저장할 수 있다
  const saved = render({ ...chicken, isSaved: true });
  assert.match(saved, /저장됨/);
  assert.match(saved, /href="\/dog-profile"/); // 저장한 알레르기는 카드에서 풀 수 없다
  assert.doesNotMatch(saved, /checkbox|잘못 말했어요/);
});

const bought = (name, verdict, reason) => ({ productId: name, optionId: "o", name, purchasedOn: "2026-12-01", verdict, reason });
const NONE = { risky: [], unknown: [], uncheckedCount: 0 };
const cardOf = (check) => renderToStaticMarkup(createElement(PurchaseCard, { check, isBusy: false, onRetry() {} }));

test("새 알레르기가 생기거나 취소될 때만 지난 구매를 다시 확인한다", async () => {
  const keyOf = (...found) => open(found).then((store) => allergyKeyOf(store.getState().rows));
  assert.equal(await keyOf(loss), ""); // 알레르기가 없으면 확인하지 않는다
  assert.equal(await keyOf({ ...chicken, sessionId: "old", isSaved: true }), ""); // 전에 다른 대화에서 말했다
  assert.equal(await keyOf(chicken), "닭"); // 저장하기 전에도 확인한다
  assert.equal(await keyOf(loss, chest, { ...chicken, isSaved: true }), "닭"); // 저장하거나 다른 말을 해도 그대로다
  assert.notEqual(await keyOf(chicken, row("b", { name: "소" })), "닭");
});

test("대화 번호로 최근 먹거리를 확인하고 문제와 확인 필요를 나눈다", async () => {
  const wise = bought("와이즈테일", "has", "알레르기 원료 포함: 닭");
  const mystery = bought("간식", "unknown", "상품 원료 정보를 확인할 수 없습니다.");
  answers.push([200, { purchases: [wise, mystery, bought("연어", "safe", "없음")], uncheckedCount: 3 }]);
  const check = await checkPurchases(TALK, new AbortController().signal);
  assert.deepEqual(calls, [{ to: "POST /api/pets/kong/recheck", body: { sessionId: "talk", purchases: "food" } }]);
  assert.deepEqual(check, { risky: [wise], unknown: [mystery], uncheckedCount: 3 });
  assert.match(cardOf(check), /알레르기 원료 있음.*와이즈테일.*12월 1일에 샀어요.*포함: 닭.*확인 필요.*간식.*3개는 확인하지 못했어요/);
});

test("조회 실패는 알리고, 문제가 없으면 카드를 띄우지 않는다", async () => {
  answers.push([503, { detail: "잠시 후" }]);
  await assert.rejects(checkPurchases(TALK, new AbortController().signal));
  assert.match(cardOf("failed"), /지난 구매를 확인하지 못했어요.*다시 확인/);
  assert.equal(cardOf(NONE), "");
  assert.match(cardOf({ ...NONE, uncheckedCount: 1 }), /1개는 확인하지 못했어요/); // 다 확인하지 못했으면 문제없음이 아니다
});

test("알레르기가 없다는 말은 저장하거나 뺄 수 있고, 지난 구매는 다시 확인하지 않는다", () => {
  const none = row("n", { kind: "no_allergy" });
  const render = (change) => renderToStaticMarkup(createElement(ChangeRow, { change, isPicked: true, isBusy: false }));
  assert.equal(titleOf(none), "알레르기 없음");
  assert.match(render(none), /checkbox.*알레르기 없음 잘못 말했어요/);
  assert.match(render({ ...none, isSaved: true }), /저장됨.*href="\/dog-profile"/);
  assert.equal(allergyKeyOf([none]), "");
});
