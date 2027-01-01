// 실행: node --test src/entities/pet/customDog.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach, mock } from "node:test";

// node는 "@/" 주소와 확장자가 없는 주소를 몰라서 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { addWeightEarly, findCustomDogUrl, makeCustomDogEarly, openCustomDog, prepareCustomDog, startCustomDog, watchCustomDog } = await import("./customDog.ts");
const { lineText } = await import("./dogLine.ts");
const { photoKeyOf } = await import("./petModel.ts");

const PHOTO = "data:image/jpeg;base64,AAAA";
const dogOf = (imageUrl = PHOTO) => ({ petId: "kong", weightKg: 4.2, photoUrl: imageUrl, images: [{ angle: "front", imageUrl }] });
const saved = () => JSON.parse(localStorage.getItem("custom-dog:kong"));
const settle = () => new Promise((resolve) => setImmediate(resolve));
let calls;
let server;
let account; // 서버의 pet_models에 저장한 것. 기기를 바꿔도 남는다

/** 다른 기기에서 로그인한 것처럼 이 브라우저에 저장한 것만 지운다. */
const changeDevice = () => localStorage.removeItem("custom-dog:kong");
/** 3D 서버에 사진을 보낸 횟수 */
const posts = () => calls.filter((call) => call.startsWith("POST")).length;

/** 1초씩 기다리는 것을 건너뛴다. */
async function pass(times = 1) {
  for (let i = 0; i < times; i++) {
    for (let j = 0; j < 5; j++) await settle();
    mock.timers.tick(1_000);
  }
  for (let j = 0; j < 5; j++) await settle();
}

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  globalThis.window = new EventTarget();
  makeCustomDogEarly([], null); // 앞의 테스트가 남긴 기다림을 지운다
  calls = [];
  server = { post: [202, { id: "abc" }], get: [[200, { status: "waiting" }], [200, { status: "working" }], [200, { status: "done" }]] };
  account = { customModelId: null, photoKey: null, saves: 0, status: 200 };
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    if (url === "/api/pets/kong/custom-model") {
      if (account.status !== 200) return Response.json({ detail: "실패" }, { status: account.status });
      if (method === "GET") return Response.json({ customModelId: account.customModelId, photoKey: account.photoKey });
      Object.assign(account, JSON.parse(body), { saves: account.saves + 1 });
      return new Response(null, { status: 204 });
    }
    calls.push(`${method} ${url}`);
    const [status, data] = method === "POST" ? server.post : url.endsWith(".bin") ? [200, {}] : server.get.length > 1 ? server.get.shift() : server.get[0];
    if (body) server.sent = JSON.parse(body);
    return { ok: status < 300, status, json: async () => data, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

test("사진과 몸무게를 보내고, 다 되면 파일을 받아 둔 뒤 폴더 주소를 알린다", async () => {
  const ready = [];
  let waits = 0;
  watchCustomDog(dogOf(), (url) => ready.push(url), () => waits++);
  await pass(2);
  assert.ok(waits > 0);
  assert.deepEqual(server.sent, { images: [{ angle: "front", imageUrl: PHOTO }], weightKg: 4.2, isEarly: false });
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
  assert.equal(calls.at(-1), "GET /api/dog-maker/dogs/abc/dog.bin");
  assert.deepEqual(saved(), { id: "abc", photoKey: photoKeyOf(dogOf().images), isSaved: true });
});

test("같은 사진으로 만든 것이 있으면 다시 보내지 않고, 사진이 바뀌면 새로 보낸다", async () => {
  server.get = [[200, { status: "done" }]];
  watchCustomDog(dogOf(), () => {});
  await pass();
  calls = [];
  assert.equal(await findCustomDogUrl("kong", photoKeyOf(dogOf().images)), "/api/dog-maker/dogs/abc/");
  watchCustomDog(dogOf(), () => {}, () => assert.fail("만들어 둔 것이 있는데 비슷한 강아지를 보여줌"));
  await pass();
  assert.ok(!calls.some((call) => call.startsWith("POST")));
  watchCustomDog(dogOf("data:image/jpeg;base64,BBBB"), () => {});
  await pass();
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

for (const isRefreshed of [true, false]) {
  test(`기다리는 사이 로그인이 만료됐을 때 새로 받${isRefreshed ? "으면 이어서 끝까지 만든다" : "지 못하면 같은 것을 되풀이하지 않고 그만둔다"}`, async () => {
    const answer = globalThis.fetch;
    let isExpired = true;
    let refreshes = 0;
    globalThis.fetch = async (url, options) => {
      if (url === "/api/auth/refresh") {
        refreshes += 1;
        isExpired = !isRefreshed;
        return { ok: isRefreshed };
      }
      if (isExpired && url.startsWith("/api/dog-maker")) return { ok: false, status: 401, json: async () => ({}) };
      return answer(url, options);
    };
    const ready = [];
    let ends = 0;
    watchCustomDog(dogOf(), (url) => ready.push(url), () => {}, () => ends++);
    await pass(3);
    assert.deepEqual(ready, isRefreshed ? ["/api/dog-maker/dogs/abc/"] : []);
    assert.equal(ends, 1);
    assert.equal(refreshes, 1);
  });
}

test("서버가 파일을 지웠으면(404) 한 번만 다시 맡긴다", async () => {
  localStorage.setItem("custom-dog:kong", JSON.stringify({ id: "old", photoKey: photoKeyOf(dogOf().images) }));
  server.get = [[404, {}]];
  watchCustomDog(dogOf(), () => assert.fail("없는 파일을 알림"));
  await pass(3);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("만드는 방법이 바뀌었으면 전에 만든 3D를 보여주다가 새것으로 바꾼다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(3);
  const ready = [];
  const noWait = () => assert.fail("전에 만든 것이 있는데 비슷한 강아지를 보여줌");
  server.post = [202, { id: "new" }];
  server.get = [[200, { status: "old" }], [200, { status: "working" }]];
  const stop = watchCustomDog(dogOf(), (...made) => ready.push(made), noWait);
  await pass(2);
  assert.deepEqual(ready, [["/api/dog-maker/dogs/abc/", true]]);
  assert.equal(server.sent.isEarly, true); // 볼 것이 있으니 새로 만드는 사람에게 차례를 내준다
  stop();
  // 새것이 다 되기 전에 화면을 다시 열어도 전에 만든 것이 먼저 나온다
  server.get = [[200, { status: "working" }], [200, { status: "done" }]];
  watchCustomDog(dogOf(), (...made) => ready.push(made), noWait);
  await pass(2);
  assert.deepEqual(ready.slice(1), [["/api/dog-maker/dogs/abc/", true], ["/api/dog-maker/dogs/new/", false]]);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 2);
});

test("다 만들었거나 못 만들게 되면 까닭과 함께 한 번 알리고, 그만 기다리면 알리지 않는다", async () => {
  const warn = mock.method(console, "warn", () => {});
  const failed = (failureReason) => [[200, { status: "working" }], [200, { status: "failed", failureReason }]];
  const done = [[200, { status: "working" }], [200, { status: "done" }]];
  for (const [post, get, reason] of [
    [202, done, null], [202, failed("error"), "error"], [202, failed("no_dog"), "no_dog"], [422, [], "bad_photo"], [500, [], "unavailable"],
  ]) {
    changeDevice();
    account.customModelId = null;
    server.post = [post, { id: "abc" }];
    server.get = get;
    const ends = [];
    watchCustomDog(dogOf(), () => {}, () => {}, (failure) => ends.push(failure));
    await settle();
    if (post === 202) assert.deepEqual(ends, []);
    await pass(4);
    assert.deepEqual(ends, [reason]);
  }
  localStorage.removeItem("custom-dog:kong");
  server.post = [202, { id: "abc" }];
  server.get = done;
  watchCustomDog(dogOf(), () => {}, () => {}, () => assert.fail("그만 기다렸는데 알림"))();
  await pass(4);
  warn.mock.restore();
});

test("강아지가 안 보이는 사진은 다시 보내지 않는다", async () => {
  server.get = [[200, { status: "failed", failureReason: "no_dog" }]];
  watchCustomDog(dogOf(), () => assert.fail("못 만든 것을 알림"));
  await pass();
  calls = [];
  watchCustomDog(dogOf(), () => {});
  await pass();
  assert.deepEqual(calls, []);
});

test("강아지가 안 보이는 사진은 다음에 열어도 까닭을 바로 알린다", async () => {
  const photoKey = photoKeyOf(dogOf().images);
  for (const [failureReason, expected] of [["bad_photo", "bad_photo"], [undefined, "no_dog"]]) { // 까닭 없이 저장한 적이 있다
    localStorage.setItem("custom-dog:kong", JSON.stringify({ id: null, photoKey, failureReason }));
    const ends = [];
    watchCustomDog(dogOf(), () => {}, () => {}, (failure) => ends.push(failure));
    await pass();
    assert.deepEqual(ends, [expected]);
  }
});

test("만들다 오류가 난 것은 화면을 다시 열면 실패라고만 하고, 다시 시도를 누르면 새로 맡긴다", async () => {
  localStorage.setItem("custom-dog:kong", JSON.stringify({ id: "abc", photoKey: photoKeyOf(dogOf().images) }));
  const failed = [200, { status: "failed", failureReason: "error" }];
  server.get = [failed];
  const ends = [];
  const watch = (isRetry) => {
    const ready = [];
    watchCustomDog(dogOf(), (url) => ready.push(url), () => {}, (failure) => ends.push(failure), () => {}, isRetry);
    return ready;
  };
  watch(false);
  await pass(3);
  assert.deepEqual([ends, posts()], [["error"], 0]);

  server.get = [failed, [200, { status: "working" }], [200, { status: "done" }]];
  const ready = watch(true);
  await pass(3);
  assert.deepEqual([ready, ends, posts()], [["/api/dog-maker/dogs/abc/"], ["error", null], 1]);

  server.get = [failed]; // 다시 만들어도 실패하면 또 맡기지 않는다
  watch(true);
  await pass(5);
  assert.deepEqual([ends, posts()], [["error", null, "error"], 2]);
});

test("서버가 꺼져 있으면 아무것도 알리지 않고, 다음에 다시 맡긴다", async () => {
  const warn = mock.method(console, "warn", () => {});
  server.post = [500, {}];
  watchCustomDog(dogOf(), () => assert.fail("못 만든 것을 알림"));
  await pass();
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(saved(), null);
  warn.mock.restore();
});

test("만드는 사이에 답이 몇 번 끊겨도 기다리고, 계속 끊기면 그만둔다", async () => {
  const ready = [];
  server.get = [[200, { status: "working" }], [500, {}], [500, {}], [200, { status: "working" }], [500, {}], [200, { status: "done" }]];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(6);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);

  const warn = mock.method(console, "warn", () => {});
  server.get = [[500, {}]];
  calls = [];
  watchCustomDog(dogOf(), () => assert.fail("못 받은 것을 알림"));
  await pass(20);
  assert.equal(calls.length, 15);
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

test("등록하기 전에는 몸무게 없이 맡기고 번호를 적지 않는다", async () => {
  prepareCustomDog(dogOf().images, null);
  await pass();
  const { draftId, ...sent } = server.sent;
  assert.match(draftId, /^[0-9a-f]{32}$/);
  assert.deepEqual(sent, { images: [{ angle: "front", imageUrl: PHOTO }], weightKg: null, isEarly: false });
  assert.equal(saved(), null);
});

test("사진을 이어서 고르는 동안에는 기다렸다가, 마지막 사진들로 한 번만 미리 만들게 한다", async () => {
  const front = { angle: "front", imageUrl: PHOTO };
  makeCustomDogEarly([front], 4.2);
  await pass();
  makeCustomDogEarly([front, { angle: "left", imageUrl: PHOTO }], 4.2);
  await pass();
  assert.ok(!calls.some((call) => call.startsWith("POST")));
  await pass(3);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
  assert.equal(server.sent.images.length, 2);
  assert.equal(server.sent.weightKg, 4.2);
  assert.equal(server.sent.isEarly, true);
});

test("사진을 확인하는 동안 기다린 만큼은 덜 기다리고 미리 만들게 한다", async () => {
  const began = Date.now();
  makeCustomDogEarly([], null);
  mock.method(Date, "now", () => began + 2_000);
  makeCustomDogEarly(dogOf().images, null);
  Date.now.mock.restore();
  mock.timers.tick(0);
  await settle();
  assert.equal(posts(), 1);
});

test("사진을 바꾸거나 지우면 하던 것을 바로 멈추게 한다", async () => {
  makeCustomDogEarly(dogOf().images, null);
  await pass(2);
  const { draftId } = server.sent;
  calls = [];
  makeCustomDogEarly(dogOf("data:image/jpeg;base64,BBBB").images, null);
  assert.deepEqual(calls, [`DELETE /api/dog-maker/drafts/${draftId}`]);
  await pass(2);
  assert.equal(server.sent.draftId, draftId);
  calls = [];
  makeCustomDogEarly([], null);
  await pass(3);
  assert.deepEqual(calls, [`DELETE /api/dog-maker/drafts/${draftId}`]);
});

test("정면이 없으면 미리 만들지 않고, 사진을 확인하면 기다리지 않고 바로 맡긴다", async () => {
  makeCustomDogEarly([{ angle: "left", imageUrl: PHOTO }], null);
  await pass(3);
  assert.ok(!calls.some((call) => call.startsWith("POST")));
  makeCustomDogEarly(dogOf().images, null);
  prepareCustomDog(dogOf().images, null);
  await settle();
  assert.equal(server.sent.isEarly, false);
  await pass(3);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("저장하면 곧 시작하려던 미리 만들기는 그만두고, 화면 이름표 없이 맡긴다", async () => {
  makeCustomDogEarly(dogOf().images, null);
  await startCustomDog(dogOf());
  await pass(3);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
  assert.equal(server.sent.draftId, undefined);
});

test("몸무게를 적으면 저장하기 전에 한 번만 보내고, 저장한 뒤에는 보내지 않는다", async () => {
  const { images } = dogOf();
  addWeightEarly(images, 4); // 고른 사진이 없으면 할 일이 없다
  await pass(3);
  assert.equal(posts(), 0);
  makeCustomDogEarly(images, null);
  await pass(3);
  addWeightEarly(images, 4);
  addWeightEarly(images, 4.2);
  await pass(3);
  assert.equal(posts(), 2);
  assert.equal(server.sent.weightKg, 4.2);
  assert.equal(server.sent.isEarly, true);
  addWeightEarly(images, 4.2);
  addWeightEarly(images, null);
  await pass(3);
  assert.equal(posts(), 2);
  prepareCustomDog(images, 4.2);
  addWeightEarly(images, 5);
  await pass(3);
  assert.equal(server.sent.weightKg, 5);
  assert.equal(server.sent.isEarly, false); // 사진을 확인하고 기다리는 사람이다
  await startCustomDog(dogOf());
  const before = posts();
  addWeightEarly(images, 6);
  await pass(3);
  assert.equal(posts(), before);
});

test("몸무게를 적는 사이에 먼저 보내던 것이 늦게 닿지 않게 끊는다", async () => {
  const { images } = dogOf();
  const signals = [];
  const reply = globalThis.fetch;
  globalThis.fetch = (url, options = {}) => {
    if (options.method === "POST") signals.push(options.signal);
    return reply(url, options);
  };
  prepareCustomDog(images, null);
  await settle();
  addWeightEarly(images, 4.2);
  await pass(2);
  assert.deepEqual(signals.map((signal) => signal.aborted), [true, false]);
});

test("저장하자마자 맡기고, 화면을 열면 다시 보내지 않고 이어서 물어본다", async () => {
  await startCustomDog(dogOf());
  assert.equal(server.sent.weightKg, 4.2);
  assert.deepEqual(saved(), { id: "abc", photoKey: photoKeyOf(dogOf().images) });
  await startCustomDog(dogOf());
  const ready = [];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(3);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("저장할 때 서버가 꺼져 있으면 화면을 열 때 다시 맡긴다", async () => {
  const warn = mock.method(console, "warn", () => {});
  server.post = [503, {}];
  await startCustomDog(dogOf());
  assert.equal(saved(), null);
  server.post = [202, { id: "abc" }];
  watchCustomDog(dogOf(), () => {});
  await pass();
  assert.equal(saved().id, "abc");
  warn.mock.restore();
});

test("줄에서 기다리는 자리를 알려 주고, 줄이 길면 3초마다 묻고, 오래 걸려도 끝까지 기다린다", async () => {
  const lines = [];
  server.get = [[200, { status: "waiting", ahead: 40, waitSeconds: 160 }]];
  const stop = watchCustomDog(dogOf(), () => {}, () => {}, () => assert.fail("줄에 있는데 그만둠"), (line) => lines.push(line));
  await pass(7);
  assert.equal(calls.filter((call) => call.startsWith("GET")).length, 3);
  assert.deepEqual(lines[0], { ahead: 40, waitSeconds: 160 });
  const began = Date.now();
  for (const [minutes, ahead] of [[10, 30], [20, 20], [30, 10], [40, 6]]) {
    server.get = [[200, { status: "waiting", ahead, waitSeconds: ahead * 4 }]];
    await pass(3);
    mock.method(Date, "now", () => began + minutes * 60_000);
    await pass(3);
  }
  server.get = [[200, { status: "working" }]];
  await pass(6);
  assert.equal(lines.at(-1), null);
  Date.now.mock.restore();
  stop();
});

for (const stuck of [{ status: "working", step: "face" }, { status: "waiting", ahead: 40, waitSeconds: 160 }]) {
  test(`서버가 멈춰 15분 동안 그대로면(${stuck.status}) 그만둔다`, async () => {
    let ends = 0;
    server.get = [[200, stuck]];
    watchCustomDog(dogOf(), () => {}, () => {}, () => ends++);
    await pass(4);
    const began = Date.now();
    mock.method(Date, "now", () => began + 14 * 60_000);
    await pass(4);
    assert.equal(ends, 0);
    mock.method(Date, "now", () => began + 16 * 60_000);
    await pass(4);
    assert.equal(ends, 1);
    Date.now.mock.restore();
  });
}

test("줄이 꽉 찬 동안에는 다시 보내는 간격을 1분까지 늘리고, 1시간쯤 뒤에는 그만둔다", async () => {
  const warn = mock.method(console, "warn", () => {});
  let ends = 0;
  server.post = [503, {}];
  watchCustomDog(dogOf(), () => {}, () => {}, () => ends++);
  const sentBy = [];
  for (const seconds of [4, 6, 10, 20, 40, 60, 60]) {
    await pass(seconds);
    sentBy.push(posts());
  }
  assert.deepEqual(sentBy, [1, 2, 3, 4, 5, 6, 7]); // 5, 15, 35, 75, 135, 195초
  assert.equal(ends, 0);
  await pass(60 * 60);
  assert.deepEqual([posts(), ends], [60, 1]);
  warn.mock.restore();
});

test("전에 만든 3D를 보여주는 동안 줄이 꽉 찼으면 그 파일을 또 받지 않는다", async () => {
  localStorage.setItem("custom-dog:kong", JSON.stringify({ id: "before", photoKey: photoKeyOf(dogOf().images) }));
  server.post = [503, {}];
  server.get = [[200, { status: "old" }]];
  const ready = [];
  const stop = watchCustomDog(dogOf(), (...made) => ready.push(made));
  await pass(40);
  assert.equal(posts(), 4);
  assert.deepEqual(ready, [["/api/dog-maker/dogs/before/", true]]);
  assert.equal(calls.filter((call) => call.endsWith(".bin")).length, 1);
  stop();
});

test("사진을 보내는 데 오래 걸려 끊겼으면 실패로 끝내지 않고 다시 맡긴다", async () => {
  const answer = globalThis.fetch;
  let isSlow = true;
  globalThis.fetch = async (url, options = {}) => {
    if (options.method !== "POST" || !isSlow) return answer(url, options);
    isSlow = false;
    throw new DOMException("늦음", "TimeoutError");
  };
  const ready = [];
  watchCustomDog(dogOf(), (url) => ready.push(url), () => {}, () => {});
  await pass(9);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
});

test("줄이 꽉 찼으면(503) 조금 뒤에 다시 맡긴다", async () => {
  const ready = [];
  server.post = [503, {}];
  watchCustomDog(dogOf(), (url) => ready.push(url), () => {}, () => {});
  await pass(3);
  assert.deepEqual(ready, []);
  server.post = [202, { id: "abc" }];
  await pass(8);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
});

test("기다리는 사람에게 보여줄 말", () => {
  assert.equal(lineText(null), null);
  assert.equal(lineText({ ahead: 0, waitSeconds: 20 }), null);
  assert.equal(lineText({ ahead: 3, waitSeconds: 30 }), "앞에 3마리가 있어요 · 1분쯤 걸려요");
  assert.equal(lineText({ ahead: 40, waitSeconds: 160 }), "앞에 40마리가 있어요 · 약 3분 걸려요");
});

test("화면을 바로 닫으면 보내지 않는다", async () => {
  watchCustomDog(dogOf(), () => assert.fail("닫은 뒤에 알림"))();
  await pass();
  assert.deepEqual(calls, []);
});

test("사진을 알아보는 값은 서버와 같고, 주소 뒤쪽의 서명과 사진의 차례가 달라도 같다", () => {
  // backend/tests/test_custom_model.py의 PHOTO_KEY_EXAMPLE과 같은 예시다
  const folder = "/pets/0b7e1f1e-6c3f-4a52-9d0e-2f6f8f0f7a11";
  const at = (sign) => [
    { angle: "left", imageUrl: `https://photos.example${folder}/b2.png?X-Amz-Signature=${sign}` },
    { angle: "front", imageUrl: `https://photos.example${folder}/a1.jpg?X-Amz-Signature=${sign}` },
  ];
  assert.equal(photoKeyOf(at(1)), "1z8bgq5rhyp");
  assert.equal(photoKeyOf(at(2).reverse()), "1z8bgq5rhyp");
});

test("다 만들어진 뒤에만 서버에 저장하고, 다시 열 때는 또 저장하지 않는다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(1);
  assert.equal(account.saves, 0);
  await pass(2);
  assert.deepEqual([account.customModelId, account.photoKey, account.saves], ["abc", photoKeyOf(dogOf().images), 1]);
  watchCustomDog(dogOf(), () => {});
  await pass(2);
  assert.equal(account.saves, 1);
});

test("다른 기기에서 열면 사진을 다시 보내지 않고 서버에 저장한 번호로 보여준다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(3);
  changeDevice();
  calls = [];
  const ready = [];
  await startCustomDog(dogOf()); // 사진은 그대로 두고 이름만 고쳐 저장했다
  assert.equal(await findCustomDogUrl("kong", photoKeyOf(dogOf().images)), "/api/dog-maker/dogs/abc/");
  watchCustomDog(dogOf(), (...made) => ready.push(made), () => assert.fail("만들어 둔 것이 있는데 만드는 중이라고 함"));
  await pass(2);
  assert.deepEqual(ready, [["/api/dog-maker/dogs/abc/", false]]);
  assert.equal(posts(), 0);
  assert.equal(account.saves, 1);
});

test("서버에 저장하기 전에 이 브라우저에만 적어 둔 번호는 볼 때 서버로 옮긴다", async () => {
  const photoKey = photoKeyOf(dogOf().images);
  localStorage.setItem("custom-dog:kong", JSON.stringify({ id: "before", photoKey }));
  server.get = [[200, { status: "done" }]];
  watchCustomDog(dogOf(), () => {});
  await pass();
  assert.deepEqual([account.customModelId, account.photoKey], ["before", photoKey]);
  assert.equal(posts(), 0);
});

test("만드는 방법이 바뀌면 새것이 다 될 때까지 서버의 전 번호를 그대로 둔다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(3);
  server.post = [202, { id: "new" }];
  server.get = [[200, { status: "old" }], [200, { status: "working" }], [200, { status: "working" }], [200, { status: "done" }]];
  watchCustomDog(dogOf(), () => {});
  await pass(1);
  assert.equal(saved().id, "new");
  assert.equal(account.customModelId, "abc");
  await pass(2);
  assert.equal(account.customModelId, "new");
});

test("만드는 방법이 바뀐 뒤 다른 기기에서 먼저 새로 만들었으면 그것을 쓴다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(3);
  account.customModelId = "other";
  server.get = [[200, { status: "old" }], [200, { status: "done" }]];
  const ready = [];
  calls = [];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(3);
  assert.equal(ready.at(-1), "/api/dog-maker/dogs/other/");
  assert.equal(posts(), 0);
});

test("사진이 바뀌었으면 서버에 있는 전 사진의 번호를 쓰지 않는다", async () => {
  watchCustomDog(dogOf(), () => {});
  await pass(3);
  changeDevice();
  server.post = [202, { id: "new" }];
  server.get = [[200, { status: "done" }]];
  const changed = dogOf("data:image/jpeg;base64,BBBB");
  assert.equal(await findCustomDogUrl("kong", photoKeyOf(changed.images)), null);
  const ready = [];
  watchCustomDog(changed, (url) => ready.push(url));
  await pass(2);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/new/"]);
});

test("번호를 서버에 묻거나 저장하지 못해도 3D는 보이고, 다음에 볼 때 다시 저장한다", async () => {
  const warn = mock.method(console, "warn", () => {});
  account.status = 500;
  const ready = [];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(3);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
  assert.equal(saved().isSaved, undefined);
  account.status = 200;
  watchCustomDog(dogOf(), () => {});
  await pass(2);
  assert.equal(account.customModelId, "abc");
  warn.mock.restore();
});

test("상대의 3D는 다 만든 것과 전에 만든 것만 보여주고, 나머지는 사진으로 보여주게 null을 준다", async () => {
  const warn = mock.method(console, "warn", () => {});
  const url = "/api/dog-maker/dogs/friend/";
  for (const [answer, expected] of [
    [[200, { status: "done" }], url],
    [[200, { status: "old" }], url],
    [[200, { status: "working" }], null],
    [[404, {}], null], // 90일 동안 안 봐서 지워졌다
    [[500, {}], null],
  ]) {
    server.get = [answer];
    assert.equal(await openCustomDog("friend"), expected);
  }
  assert.equal(posts(), 0);
  warn.mock.restore();
});
