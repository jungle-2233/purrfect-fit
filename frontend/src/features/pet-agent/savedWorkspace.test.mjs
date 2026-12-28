import assert from "node:assert/strict";
import test from "node:test";
import { parseSaved } from "./savedWorkspace.ts";

const workspace = (snapshot = {}) => ({
  owner: "me",
  scroll: { pane: 120, page: 0 },
  snapshot: {
    scenarioId: "default",
    isClosetOpen: false,
    categoryTab: "all",
    closetCategoryTab: "food",
    activeConditions: [{ id: "c", kind: "budget", priority: "required", label: "예산", value: "50000" }],
    pinnedIds: ["9c9818a0-7221-4d4d-ae3a-21221d5ce66b"],
    previousRecommendedIds: [],
    dismissedMismatchIds: [],
    proposals: [],
    lastNotice: { intent: "search", userText: "추천해줘", replyMessage: "골라 봤어요" },
    inputText: "",
    selectedScope: "profile_save",
    ...snapshot,
  },
});

test("저장한 상태를 그대로 읽는다", () => {
  assert.deepEqual(parseSaved(JSON.stringify(workspace())), workspace());
});

test("깨졌거나 형식이 다른 값은 버린다", () => {
  for (const raw of [null, "", "{", "null", "3", "{}", "[]", '{"owner":"me"}']) {
    assert.equal(parseSaved(raw), null, String(raw));
  }
  const broken = [
    { scenarioId: "none" },
    { pinnedIds: "9c9818a0-7221-4d4d-ae3a-21221d5ce66b" },
    { activeConditions: [{ id: "c" }] },
    { proposals: [null] },
    { lastNotice: undefined },
    { categoryTab: "toy" },
  ].map((snapshot) => workspace(snapshot));
  broken.push({ ...workspace(), scroll: { pane: null, page: 0 } });
  for (const saved of broken) assert.equal(parseSaved(JSON.stringify(saved)), null);
});
