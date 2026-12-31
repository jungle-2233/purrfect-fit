import assert from "node:assert/strict";
import { test } from "node:test";
import { standInFor } from "./stand-in.js";

test("빈 칸을 채운 그림은 칸을 따라 좁아진다. 칸 밖으로 넘어간 만큼은 그대로 넓다", (t) => {
  globalThis.document = { createElement: () => ({ style: {}, getContext: () => ({ drawImage() {} }) }) };
  t.after(() => delete globalThis.document);
  const leftBy = (width, height) =>
    standInFor({ width, height, style: { cssText: "" }, offsetWidth: width, offsetHeight: height, parentElement: { clientWidth: 796, clientHeight: 312 } }).style;
  assert.deepEqual([leftBy(796, 312).width, leftBy(796, 312).height], ["calc(100% + 0px)", "calc(100% + 0px)"]);
  assert.deepEqual([leftBy(956, 472).width, leftBy(956, 472).height], ["calc(100% + 160px)", "calc(100% + 160px)"]);
});
