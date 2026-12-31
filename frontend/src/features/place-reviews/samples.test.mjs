import assert from "node:assert/strict";
import test from "node:test";
import { clearInvalidReviews, loadPreview, readReview } from "../../entities/place-review/previewStorage.ts";
import { previewRows, storageKey } from "./samples.ts";

const entry = {
  kind: "hotel", date: "2027.01.01", body: "잘 쉬고 왔어요.", rating: 2,
};

test("한 업종의 손상된 저장값은 다른 업종에 영향을 주지 않는다", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map([[storageKey("hotel"), JSON.stringify(entry)]]);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, value: { getItem: key => values.get(key) ?? null, removeItem: key => values.delete(key) },
  });
  try {
    for (const raw of ["{", "null", "{}", JSON.stringify({ ...entry, kind: "grooming", rating: 0 })]) {
      values.set(storageKey("grooming"), raw);
      const { saved, invalid } = loadPreview(storageKey);
      assert.deepEqual(invalid, ["grooming"]);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].body, entry.body);
    }
    clearInvalidReviews(["grooming", "hotel"], storageKey);
    assert.equal(values.get(storageKey("hotel")), JSON.stringify(entry));
    assert.equal(values.has(storageKey("grooming")), false);
    assert.deepEqual(loadPreview(storageKey).invalid, []);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

test("빈 화면에는 평점과 후기가 없다", () => {
  const result = previewRows([entry], "hotel", "empty", "all", "recent");
  assert.deepEqual(result, { rows: [], score: null, counts: [0, 0, 0, 0, 0] });
});

test("내 후기 필터는 본인 업종만 표시하고 정렬해도 별점 분포는 유지된다", () => {
  const get = sort => previewRows([{ ...entry, mine: true }], "grooming", "mine", "hotel", sort);
  const recent = get("recent");
  assert.equal(recent.rows[0].body, entry.body);
  assert.ok(recent.rows.every(row => row.mine && row.kind === "hotel"));
  assert.equal(recent.counts.reduce((a, b) => a + b), recent.rows.length);
  assert.deepEqual(get("high").counts, get("low").counts);
  assert.equal(get("high").rows[0].rating, Math.max(...recent.rows.map(row => row.rating)));
  assert.equal(get("low").rows[0].rating, Math.min(...recent.rows.map(row => row.rating)));
});

test("저장소 읽기가 차단되면 복구 중에도 삭제하지 않는다", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let removed = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem() { throw new Error("blocked"); },
      removeItem() { removed = true; },
    },
  });
  try {
    const result = loadPreview(storageKey);
    assert.deepEqual(result.unavailable, ["grooming", "hotel"]);
    assert.deepEqual(result.invalid, []);
    assert.equal(result.resetMode, "none");
    clearInvalidReviews(["grooming", "hotel"], storageKey);
    assert.equal(removed, false);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});


test("예약과 후기에서 공백, 잘못된 날짜 형식, 소수·문자열 별점은 작성 완료가 아니다", t => {
  let raw;
  const key = storageKey("hotel");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, value: { getItem: name => name === key ? raw : null },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  for (const change of [{ body: " " }, { date: "2027-01-01" }, { rating: 4.5 }, { rating: "4" }]) {
    raw = JSON.stringify({ ...entry, ...change });
    assert.equal(readReview(key, "hotel").status, "invalid");
    assert.deepEqual(loadPreview(storageKey).invalid, ["hotel"]);
  }
  raw = JSON.stringify(entry);
  assert.equal(readReview(key, "hotel").status, "saved");
  assert.equal(loadPreview(storageKey).resetMode, "all");
});

test("접근 차단과 손상이 섞이면 손상된 값만 지우고 복구된 값은 유지한다", t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let raw = "{";
  const removed = [];
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, value: {
      getItem(key) {
        if (key === storageKey("grooming")) throw new Error("blocked");
        return raw;
      },
      removeItem(key) { removed.push(key); raw = null; },
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const result = loadPreview(storageKey);
  assert.equal(result.resetMode, "invalid");
  assert.deepEqual(result.invalid, ["hotel"]);
  assert.deepEqual(result.unavailable, ["grooming"]);
  raw = JSON.stringify(entry);
  clearInvalidReviews(result.invalid, storageKey);
  assert.deepEqual(removed, []);
  assert.equal(loadPreview(storageKey).resetMode, "none");
  raw = "{";
  clearInvalidReviews(result.invalid, storageKey);
  assert.deepEqual(removed, [storageKey("hotel")]);
});
