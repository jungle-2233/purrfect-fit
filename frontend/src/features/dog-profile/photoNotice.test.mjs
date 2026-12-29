// 실행: node --test src/features/dog-profile/photoNotice.test.mjs
// 사진 일부를 저장하지 못했다는 안내가 다음 저장이 성공할 때까지 한 군데에만 남는지 본다.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";
import ts from "typescript";

// 브라우저 없이 훅과 화면 함수를 직접 부르려고 react의 훅만 간단한 것으로 바꾼다. 값은 부른 순서대로 cells에 남는다.
let cells;
let turn;
const cell = (make) => {
  const index = turn++;
  if (!(index in cells)) cells[index] = make();
  return index;
};
globalThis.testHooks = {
  useState(first) {
    const mine = cells;
    const index = cell(() => (typeof first === "function" ? first() : first));
    return [mine[index], (value) => void (mine[index] = typeof value === "function" ? value(mine[index]) : value)];
  },
  useRef: (current) => cells[cell(() => ({ current }))],
  useEffect: (run) => void cell(run), // 처음 한 번만
  useLayoutEffect() {},
  useId: () => "id",
};
const names = Object.keys(globalThis.testHooks).join(", ");
/** 안내와 상관없는 것은 빈 것으로 바꾼다. */
const fakes = {
  react: `export const { ${names} } = globalThis.testHooks;`,
  "next/image": "export default null;",
};

// node는 "@/" 주소, 확장자가 없는 주소, tsx를 몰라서 바꿔 준다.
registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.includes("/node_modules/")) return next(name, context);
    const card = name.match(/\/(\w+Card|ProfileSummary|LoginAgain)$/)?.[1];
    const fake = card ? `export const ${card} = null;` : fakes[name];
    if (fake) return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
    if (!/^(@\/|\.\.?\/)/.test(name)) return next(name, context);
    const base = name.startsWith("@/") ? new URL(`../../${name.slice(2)}`, import.meta.url) : new URL(name, context.parentURL);
    const found = ["", ".ts", ".tsx"].map((end) => new URL(base.href + end)).find((url) => /\.\w+$/.test(url.pathname) && existsSync(url));
    return next(found?.href ?? name, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { useDogProfile } = await import("./hooks/useDogProfile.ts");
const { EditView } = await import("./components/EditView.tsx");
const { SaveMessage } = await import("./components/SaveMessage.tsx");

const photo = (text) => `data:image/jpeg;base64,${btoa(text)}`;
const LEFT_FAILED = /왼쪽 사진은 저장하지 못했어요/;
const RIGHT_FAILED = /오른쪽 사진은 저장하지 못했어요/;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let server; // { pet, broken: 저장에 실패할 방향, isDown: 프로필 저장도 실패 }
let hookCells;
let viewCells;

const run = (own, work) => {
  [cells, turn] = [own, 0];
  return work();
};
const hook = () => run(hookCells, useDogProfile);
const view = () => run(viewCells, () => EditView({ profile: hook() }));

function* elements(node) {
  if (Array.isArray(node)) for (const child of node) yield* elements(child);
  else if (node?.props) {
    if (node.type === SaveMessage) yield* elements(SaveMessage(node.props));
    else {
      yield node;
      yield* elements(node.props.children);
    }
  }
}
const textOf = (node) =>
  Array.isArray(node) ? node.map(textOf).join("") : typeof node === "string" ? node : node?.props ? textOf(node.props.children) : "";
/** 화면에 나온 안내들. 빈 것은 뺀다. */
const notices = () => [...elements(view())].filter(({ props }) => props.role === "status").map(textOf).filter(Boolean);
const submit = async () => {
  [...elements(view())].find(({ type }) => type === "form").props.onSubmit({ preventDefault() {} });
  await settle();
};
const assertOnly = (pattern) => {
  const shown = notices();
  assert.equal(shown.length, 1, shown.join(" / "));
  assert.match(shown[0], pattern);
};

/** 처음 등록하면서 왼쪽 사진만 실패한 상태로 만든다. */
async function registerWithLeftFailed() {
  hook();
  await settle();
  hook().setField("name", "콩이");
  hook().setField("weightKg", "4.25");
  hook().setField("images", [{ angle: "front", imageUrl: photo("f") }, { angle: "left", imageUrl: photo("l") }]);
  server.broken = ["left"];
  await hook().save();
}

beforeEach((t) => {
  t.mock.method(console, "error", () => {}); // 일부러 낸 실패
  [server, hookCells, viewCells] = [{ pet: null, broken: [], isDown: false }, [], []];
  globalThis.window = new EventTarget();
  globalThis.document = { getElementById: () => null, getElementsByName: () => [] };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.fetch = async (address, { method = "GET", body } = {}) => {
    if (address === "/api/dog-look") return new Response("", { status: 503 });
    const angle = address.match(/images\/(\w+)$/)?.[1];
    if (method === "GET") return Response.json(server.pet ? [server.pet] : []);
    if (angle ? server.broken.includes(angle) : server.isDown) return Response.json({}, { status: 503 });
    if (method === "POST") server.pet = { petId: "kong", ...JSON.parse(body), images: [] };
    if (method === "PATCH") server.pet = { ...server.pet, ...JSON.parse(body) };
    if (angle) {
      const others = server.pet.images.filter((image) => image.angle !== angle);
      server.pet = { ...server.pet, images: method === "PUT" ? [...others, { angle, imageUrl: `https://bucket.test/${angle}.jpg` }] : others };
    }
    return Response.json(server.pet);
  };
});

test("처음 등록한 직후: 칸을 고치거나 사진을 바꿔도 사진 실패 안내가 남는다", async () => {
  await registerWithLeftFailed();
  assertOnly(LEFT_FAILED);
  hook().setField("name", "콩");
  assertOnly(LEFT_FAILED);
  hook().photos.remove("left");
  assertOnly(LEFT_FAILED);
});

test("다시 저장해 또 실패하면 새 안내로 바뀌고, 칸을 고쳐도 남는다", async () => {
  await registerWithLeftFailed();
  notices();
  server.broken = ["right"];
  hook().setField("images", [...hook().form.images, { angle: "right", imageUrl: photo("r") }]);
  await submit();
  assertOnly(RIGHT_FAILED);
  hook().setField("name", "콩");
  assertOnly(RIGHT_FAILED);
});

test("저장하는 중에는 숨기고, 성공하면 지운다. 그 뒤 칸을 고쳐도 다시 나오지 않는다", async () => {
  await registerWithLeftFailed();
  notices();
  server.broken = [];
  const saving = submit();
  assert.equal(hook().status, "saving");
  assert.deepEqual(notices(), []);
  await saving;
  assert.deepEqual(notices(), ["저장했어요."]);
  hook().setField("name", "콩");
  assert.deepEqual(notices(), []);
});

test("프로필 저장까지 실패해도 사진 안내는 같은 자리에 남는다", async () => {
  await registerWithLeftFailed();
  notices();
  server.isDown = true;
  await submit();
  assertOnly(LEFT_FAILED);
  assertOnly(/저장하지 못했어요\. 다시 눌러 주세요\./);
});

test("모두 저장되면 처음 등록한 직후에 등록했다고만 알린다", async () => {
  hook();
  await settle();
  hook().setField("name", "콩이");
  hook().setField("weightKg", "4.25");
  await hook().save();
  assert.equal(server.pet, null); // 정면 사진이 없으면 등록하지 않는다
  assert.match(hook().photos.errors.front, /꼭 필요한 사진/);
  hook().setField("images", [{ angle: "front", imageUrl: photo("f") }]);
  await hook().save();
  assert.deepEqual(notices(), ["등록했어요. 여기서 언제든 고칠 수 있어요."]);
});
