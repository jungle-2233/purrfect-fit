// 실행: node --test src/features/pet-agent/try-on/received.test.mjs
// 미리 받아 둔 3D 옷과 사이즈 판정을 누를 때 다시 기다리지 않는지 본다.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { fetchClothStatus, fetchProductClothes, lastClothes } = await import("../../../components/dog-3d/productClothes.ts");
const { askVerdict, lastVerdict } = await import("../../../entities/product/askVerdict.ts");

const answer = (body) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
/** 백엔드 대신 답하고, 물은 주소를 모은다 */
function listen(t, reply) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).endsWith("index.json")) return answer({});
    asked.push(String(url));
    return reply(String(url));
  });
  return asked;
}

test("다 만들어진 옷은 10분 동안 다시 묻지 않고, 만드는 중인 옷은 다시 묻는다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  let status = "processing";
  const cloth = { color: "", hex: "#ffffff", item: { name: "옷" }, textureUrl: "https://s3/a.webp?signature=1" },
    asked = listen(t, () => answer({ status, clothes: status === "ready" ? [cloth] : [] }));
  assert.equal((await fetchProductClothes("new")).isMaking, true);
  assert.equal(lastClothes("new"), null, "아직 없는 옷은 받아 둔 것으로 치지 않는다");
  status = "ready";
  assert.equal((await fetchProductClothes("new")).clothes.length, 1);
  assert.equal((await fetchProductClothes("new")).clothes[0].item.textureUrl, cloth.textureUrl);
  assert.equal(asked.length, 2);
  assert.equal(lastClothes("new")[0].item.textureUrl, cloth.textureUrl);
  t.mock.timers.tick(10 * 60_000);
  assert.equal(lastClothes("new"), null);
  await fetchProductClothes("new");
  assert.equal(asked.length, 3, "그림의 주소가 닫히기 전에 새로 받는다");
});

test("3D 옷이 있는지 알려 주고, 확인하지 못하면 없다고 하지 않는다", async (t) => {
  const cloth = { color: "", hex: "#ffffff", item: { name: "옷" }, textureUrl: "https://s3/a.webp" };
  const made = {
    done: ["ready", [cloth]], again: ["processing", [cloth]], first: ["processing", []], failed: ["failed", []], none: ["none", []],
  };
  listen(t, (url) => {
    const found = made[url.split("/").at(-2)];
    return found ? answer({ status: found[0], clothes: found[1] }) : new Response("", { status: 500 });
  });
  const ids = [...Object.keys(made), "down"];
  assert.deepEqual(await Promise.all(ids.map(fetchClothStatus)), ["ready", "ready", "making", "none", "none", null]);
});

test("받아 둔 판정은 같은 치수일 때만 쓰고, 새로 받지 못하면 앞의 판정을 쓴다", async (t) => {
  const dog = { petId: "pet", neckCm: 24, chestCm: 38, backCm: 28 };
  let isDown = false;
  listen(t, () => (isDown ? new Response("", { status: 500 }) : answer({ verdict: "fit", recommendedSizeId: "m", sizes: [] })));
  assert.equal(lastVerdict(dog, "vest"), undefined);
  const verdict = await askVerdict(dog, "vest");
  assert.equal(verdict.recommendedSizeId, "m");
  assert.ok(lastVerdict({ ...dog }, "vest") === verdict);
  assert.equal(lastVerdict({ ...dog, chestCm: 40 }, "vest"), undefined);
  isDown = true;
  assert.ok((await askVerdict(dog, "vest")) === verdict);
  assert.equal(await askVerdict(dog, "coat"), null);
});
