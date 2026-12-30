import assert from "node:assert/strict";
import test from "node:test";
import { dogLength, pathTo, readWaited, saveWaited, stopWaiting } from "./waiting.ts";

const storage = () => {
  const kept = new Map();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
};

test("본 시간을 이어서 세고, 한 번 나오면 그 탭에서는 다시 나오지 않는다", () => {
  const tab = storage();
  assert.equal(readWaited(tab), 0);
  saveWaited(42, tab);
  assert.equal(readWaited(tab), 42);
  stopWaiting(tab);
  assert.equal(readWaited(tab), null);
});

test("화면 왼쪽 밖에서 시작해 버튼 가운데에서 끝나고, 버튼을 지나쳤다 돌아오지 않는다", () => {
  for (const [width, height] of [[1920, 1070], [1280, 720], [390, 844]]) {
    const button = [width - 110, height - 46];
    const length = dogLength(width);
    const path = pathTo(button, length, width, height);
    assert.ok(path[0][0] < 0);
    assert.deepEqual(path.at(-1), button);
    path.slice(1).forEach(([x], index) => assert.ok(x > path[index][0], `${width}: ${index}`));
  }
});
