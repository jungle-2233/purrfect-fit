import assert from "node:assert/strict";
import test from "node:test";
import { parseVisits, putVisit } from "./savedVisit.ts";

const visit = (id, snapshot = {}) => ({
  id,
  owner: "me",
  scroll: { pane: 120, page: 0 },
  snapshot: {
    scenarioId: "default",
    isClosetOpen: false,
    categoryTab: "all",
    closetCategoryTab: "food",
    activeConditions: [{ id: "c", kind: "budget", priority: "required", label: "예산", value: "50000" }],
    pinnedIds: ["prod-padding-b"],
    previousRecommendedIds: [],
    dismissedMismatchIds: [],
    proposals: [],
    lastNotice: { intent: "search", userText: "추천해줘", replyMessage: "골라 봤어요" },
    inputText: "",
    selectedScope: "profile_save",
    ...snapshot,
  },
});

test("저장한 방문을 그대로 읽는다", () => {
  assert.deepEqual(parseVisits(JSON.stringify([visit("a"), visit("b")])), [visit("a"), visit("b")]);
});

test("깨졌거나 형식이 다른 값은 버린다", () => {
  for (const raw of [null, "", "{", "null", "3", "{}", "[null]", '[{"id":"a"}]']) {
    assert.deepEqual(parseVisits(raw), [], String(raw));
  }
  const broken = [
    { scenarioId: "none" },
    { pinnedIds: "prod-padding-b" },
    { activeConditions: [{ id: "c" }] },
    { proposals: [null] },
    { lastNotice: undefined },
    { categoryTab: "toy" },
  ].map((snapshot) => visit("bad", snapshot));
  broken.push({ ...visit("bad"), scroll: { pane: null, page: 0 } });
  assert.deepEqual(parseVisits(JSON.stringify([...broken, visit("good")])), [visit("good")]);
});

test("같은 방문은 바꾸고 최근 5개만 남긴다", () => {
  let visits = [];
  for (const id of ["a", "b", "c", "d", "e", "f"]) visits = putVisit(visits, visit(id));
  assert.deepEqual(visits.map(({ id }) => id), ["f", "e", "d", "c", "b"]);
  visits = putVisit(visits, visit("d", { pinnedIds: [] }));
  assert.deepEqual(visits.map(({ id }) => id), ["d", "f", "e", "c", "b"]);
  assert.deepEqual(visits[0].snapshot.pinnedIds, []);
});
