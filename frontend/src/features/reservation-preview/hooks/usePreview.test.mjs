import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

// 주소와 저장소를 바꾸면서 실제 미리보기 훅의 목록과 상세를 함께 확인한다.
const mocks = {
  react: "export const useState = value => globalThis.stateSlot(value); export const useEffect = fn => globalThis.effect = fn;",
  "next/navigation": "export const useSearchParams = () => globalThis.params;",
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) {
      return { url: "data:text/javascript," + encodeURIComponent(mocks[name]), shortCircuit: true };
    }
    if (name === "@/entities/place-review/previewStorage") {
      return next("../../../entities/place-review/previewStorage.ts", context);
    }
    return next(name === "../scenarios" ? "../scenarios.ts" : name, context);
  },
});
const { usePreview: readPreview } = await import("./usePreview.ts");
const venues = { grooming: { key: "g" }, hotel: { key: "h" } };
const key = "reservation-preview-v1";
const storage = new Map();
let slots, index, cleanup;
globalThis.stateSlot = (initial) => {
  const slot = index++;
  if (!(slot in slots)) slots[slot] = initial;
  return [slots[slot], value => { slots[slot] = value; }];
};
globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) });

function render(kind = "all", booking = "", view = "alerts") {
  globalThis.params = new URLSearchParams({ kind, booking, view });
  index = 0;
  return readPreview(venues);
}

function mount() {
  cleanup?.();
  slots = [];
  render();
  cleanup = globalThis.effect();
}

beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  } });
  mount();
});

for (const kind of ["grooming", "hotel"]) {
  const other = kind === "hotel" ? "grooming" : "hotel";
  test(kind + " 모두 읽음은 다른 업종의 읽음·미확인 상태를 보존한다", () => {
    assert.equal(render().unread.length, 8);
    render(other).open(other + "-confirmed");
    assert.equal(render(kind).unread.length, 4);
    render(kind).readAll();
    mount();
    assert.equal(render(kind).unread.length, 0);
    assert.equal(render(other).unread.length, 3);
    assert.equal(render().unread.length, 3);
    render().readAll();
    assert.equal(render().unread.length, 0);
  });

  test(kind + " 취소 후 새로 불러와도 알림과 내역의 목록·상세가 일치한다", () => {
    const id = kind + "-confirmed";
    render(kind, id).cancel();
    mount();
    for (const view of ["alerts", "history"]) {
      const model = render(kind, id, view);
      assert.equal(model.visible.find(row => row.id === id).stage, "user");
      assert.equal(model.current.stage, "user");
      assert.equal(render(other, other + "-confirmed", view).current.stage, "confirmed");
    }
  });
}

test("손상된 값은 초기화하고 저장소 접근이 회복되면 경고를 지운다", () => {
  for (const raw of ["{", '{"read":[1],"canceled":[]}']) {
    render().readAll();
    storage.set(key, raw);
    window.dispatchEvent(new Event("focus"));
    assert.equal(render().unread.length, 8);
    assert.equal(render().warning, false);
  }
  const get = localStorage.getItem;
  localStorage.getItem = () => { throw new Error("storage disabled"); };
  window.dispatchEvent(new Event("focus"));
  assert.equal(render().warning, true);
  localStorage.getItem = get;
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(render().warning, false);
});

test("예약의 작성 완료 표시는 유효한 후기만 반영한다", () => {
  const row = { kind: "hotel", date: "2026.12.31", rating: 4, body: "잘 쉬었어요" };
  for (const change of [{}, { body: " " }, { rating: 4.5 }, { date: "2026-12-31" }, { kind: "grooming" }]) {
    storage.set("h", JSON.stringify({ ...row, ...change }));
    window.dispatchEvent(new Event("storage"));
    assert.equal(render("hotel").reviewed, Object.keys(change).length === 0);
  }
});
