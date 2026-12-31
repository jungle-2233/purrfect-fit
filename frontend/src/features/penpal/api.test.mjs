// 실행: node --test src/features/penpal/api.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

// node는 "@/"와 확장자 없는 주소를 몰라서 .ts 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const api = await import("./api.ts");
const { keepPhotoUrl } = await import("./photoUrls.ts");

const EMPTY = { isOn: true, isSuspended: false, drawn: null, redrawsLeft: 3, replyLimitMinutes: 10080, nextFirstLetterAt: null, threads: [] };
let requests;

function answer(status, body) {
  globalThis.fetch = async (url, { method = "GET", body: sent } = {}) => {
    requests.push([method, url, sent ? JSON.parse(sent) : null]);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  };
}

beforeEach(() => {
  requests = [];
});

test("약속한 주소와 값으로 부른다", async () => {
  answer(200, EMPTY);
  const draft = { letterId: "l1", body: "안녕" };
  await api.fetchPenpal();
  await api.joinPenpal(true);
  await api.joinPenpal();
  await api.leavePenpal();
  await api.redrawPenpal();
  await api.sendFirstLetter("p1", draft);
  await api.endPenpal("a");
  await api.blockPenpal("a");
  await api.reportPenpal("a", { reason: "spam", detail: null });
  await api.fetchLetters("a");
  await api.sendReply("a", draft);
  answer(204);
  await api.markRead("a", "l1");
  assert.deepEqual(requests, [
    ["GET", "/api/penpals", null],
    ["POST", "/api/penpals/join", { isAdult: true }],
    ["POST", "/api/penpals/join", {}],
    ["POST", "/api/penpals/leave", null],
    ["POST", "/api/penpals/redraw", null],
    ["POST", "/api/penpals", { petId: "p1", ...draft }],
    ["POST", "/api/penpals/a/end", null],
    ["POST", "/api/penpals/a/block", null],
    ["POST", "/api/penpals/a/report", { reason: "spam", detail: null }],
    ["GET", "/api/penpals/a/letters", null],
    ["POST", "/api/penpals/a/letters", draft],
    ["PATCH", "/api/penpals/a/read", { letterId: "l1" }],
  ]);
});

test("서버가 까닭을 알려 준 실패만 그 문구를 보여 준다", async () => {
  const textOf = async (status, detail) => {
    answer(status, { detail });
    return api.failureText(await api.redrawPenpal().catch((error) => error), "다시 눌러 주세요.");
  };
  assert.equal(await textOf(409, "다시 뽑기를 모두 썼어요."), "다시 뽑기를 모두 썼어요.");
  assert.equal(await textOf(404, "펜팔을 찾을 수 없어요."), "펜팔을 찾을 수 없어요.");
  assert.equal(await textOf(401, "로그인이 필요합니다."), "로그인이 풀렸어요. 다시 로그인해 주세요.");
  assert.equal(await textOf(500, "서버 오류"), "다시 눌러 주세요.");
  assert.equal(api.failureText(new TypeError("연결 끊김"), "다시 눌러 주세요."), "다시 눌러 주세요.");
});

test("같은 사진이면 10분 동안 쓰던 주소를 이어 쓴다", () => {
  const url = (path, sign, now) => keepPhotoUrl({ petId: "bori", imageUrl: path && `https://s3.test/${path}.jpg?sign=${sign}` }, now).imageUrl;
  assert.equal(url("a", 1, 0), "https://s3.test/a.jpg?sign=1");
  assert.equal(url("a", 2, 5000), "https://s3.test/a.jpg?sign=1");
  assert.equal(url("b", 3, 6000), "https://s3.test/b.jpg?sign=3", "사진을 바꾸면 바로 새 사진이 나온다");
  assert.equal(url("b", 4, 6000 + 10 * 60_000), "https://s3.test/b.jpg?sign=4", "주소가 닫히기 전에 바꾼다");
  assert.equal(url(null), null);
});
