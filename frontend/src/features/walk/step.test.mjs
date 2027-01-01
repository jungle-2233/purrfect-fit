// 실행: node --test src/features/walk/step.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { besideOf, createMeeting, createSharer } from "./step.ts";

const HERE = { x: 0, z: 0, yaw: 0, fast: false };

test("움직였을 때만, 너무 잦지 않게 알린다", () => {
  const sent = [];
  const share = createSharer((step) => sent.push(step) > 0);
  share(HERE, 1_000);
  share({ ...HERE, x: 1 }, 1_050); // 너무 이르다
  share(HERE, 1_200); // 그대로다
  share({ ...HERE, x: 1 }, 1_300);
  share({ ...HERE, x: 1, fast: true }, 1_500);
  assert.deepEqual(sent.map(({ x, fast }) => [x, fast]), [[0, false], [1, false], [1, true]]);
});

test("보내지 못한 자리는 다시 알리고, 여러 바퀴 돈 각도는 서버가 받는 범위로 바꾼다", () => {
  let isOnline = false;
  const sent = [];
  const share = createSharer((step) => {
    if (isOnline) sent.push(step);
    return isOnline;
  });
  share({ ...HERE, yaw: 20 }, 1_000);
  isOnline = true;
  share({ ...HERE, yaw: 20 }, 2_000);
  assert.equal(sent.length, 1);
  assert.ok(Math.abs(sent[0].yaw - (20 - 6 * Math.PI)) < 1e-9);
});

test("노는 동안에는 알리지 않고, 다 놀았거나 보호자가 움직이면 바로 알린다", () => {
  const sent = [];
  const share = createSharer((step) => sent.push(step) > 0);
  share(HERE, 1_000);
  share(null, 2_000);
  share({ ...HERE, auto: true }, 3_000); // 놀다가 옮겨 간 자리. 거의 그대로여도 알린다
  share({ ...HERE, auto: true }, 4_000);
  share({ ...HERE, auto: false }, 5_000); // 누르자마자라 아직 안 움직였다
  assert.deepEqual(sent.map(({ auto }) => auto), [undefined, true, false]);
});

test("먼저 온 친구가 멀리 있을 때만 그 곁으로 간다", () => {
  assert.equal(besideOf([], HERE), null);
  assert.equal(besideOf([{ ...HERE, x: 3 }], HERE), null);
  const spot = besideOf([{ ...HERE, x: 30 }], HERE, () => 0.25);
  assert.ok(Math.hypot(spot.x - 30, spot.z) < 2);
});

/** 자리만 기억하는 들판 */
function fakeParty() {
  const party = { led: {}, moves: [], played: [], setFriends() {}, here: () => HERE };
  party.lead = (id, step) => { party.led[id] = step; };
  party.play = (play) => party.played.push(play);
  party.moveTo = (spot) => party.moves.push(spot);
  return party;
}
const FAR = ["mate", { ...HERE, x: 40 }];

test("3D와 연결 가운데 무엇이 먼저 준비돼도 친구 곁으로 한 번만 간다", () => {
  for (const isOpenFirst of [true, false]) {
    const party = fakeParty();
    const meeting = createMeeting();
    const ready = [() => meeting.open(party), () => meeting.connect(() => true, "me", [FAR], [], [])];
    for (const step of isOpenFirst ? ready : ready.reverse()) step();
    assert.equal(party.moves.length, 1);
    assert.deepEqual(party.led.mate, FAR[1]);
    meeting.disconnect();
    assert.equal(party.led.mate, null); // 끊긴 동안에는 스스로 다닌다
    meeting.connect(() => true, "me", [FAR], [], []);
    assert.equal(party.moves.length, 1); // 다시 연결됐다고 끌려가지 않는다
  }
});

test("내가 먼저 와 있었으면 나중에 온 친구에게 끌려가지 않는다", () => {
  const party = fakeParty();
  const meeting = createMeeting();
  meeting.open(party);
  meeting.connect(() => true, "me", [], [], []);
  meeting.lead(...FAR);
  assert.deepEqual(party.moves, []);
});

const PLAY = { id: 1, kind: "sniff", dogs: ["mate", "me"], x: 0, z: 0, yaw: 0, hand: 1, ago: 2 };

test("3D가 늦게 열려도 하고 있던 놀이를 보여 주고, 내 강아지는 null로 바꾼다", (t) => {
  let now = 1_000;
  t.mock.method(performance, "now", () => now);
  const party = fakeParty(), meeting = createMeeting();
  meeting.connect(() => true, "me", [], [PLAY], []);
  now += 3_000;
  meeting.open(party);
  assert.deepEqual(party.played, [{ ...PLAY, dogs: ["mate", null], ago: 5 }]);
  meeting.play({ ...PLAY, id: 2 });
  assert.equal(party.played.at(-1).ago, 2);
});

test("3D가 열리기 전에 친구가 움직였으면 그 놀이는 이미 끝난 것이다", () => {
  const party = fakeParty(), meeting = createMeeting();
  meeting.connect(() => true, "me", [], [PLAY], []);
  meeting.lead("mate", { ...HERE, auto: true });
  meeting.lead("mate", { ...HERE, auto: false });
  meeting.open(party);
  assert.deepEqual(party.played, []);
});
