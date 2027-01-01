// 실행: node --test src/features/walk/weather.test.mjs
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { register } from "node:module";

// "@/lib/apiClient"는 테스트에서 못 읽으므로 빈 것으로 바꾼다
register(`data:text/javascript,${encodeURIComponent('export const resolve = (name, context, next) => name === "@/lib/apiClient" ? { url: "data:text/javascript,export const apiRequest = () => {}", shortCircuit: true } : next(name, context);')}`);
const { watchWeather, weatherText } = await import("./weather.ts");

const rain = { sky: "rain", strength: 2, temperatureC: 7.3, isDay: true };
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("날씨와 기온을 우리말로 적는다", () => {
  assert.equal(weatherText(rain), "비가 와요 7°");
  assert.equal(weatherText({ ...rain, sky: "snow", strength: 3, temperatureC: -0.3 }), "눈이 많이 와요 0°");
});

test("서버가 알려 준 때에 다시 묻고, 실패하면 보던 날씨를 두고 1분 뒤에 다시 묻는다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  mock.method(console, "error", () => {});
  const replies = [{ weather: rain, checkAfterSeconds: 300 }, new Error("끊김"), { weather: null, checkAfterSeconds: 60 }];
  const seen = [];
  let asked = 0;
  const stop = watchWeather((weather) => seen.push(weather), async () => {
    const reply = replies[asked++];
    if (reply instanceof Error) throw reply;
    return reply;
  });
  await settle();
  assert.deepEqual(seen, [rain]);
  t.mock.timers.tick(299_000);
  assert.equal(asked, 1);
  t.mock.timers.tick(1_000);
  await settle();
  assert.equal(asked, 2);
  assert.deepEqual(seen, [rain]);
  t.mock.timers.tick(60_000);
  await settle();
  assert.deepEqual(seen, [rain, null]);
  stop();
  t.mock.timers.tick(600_000);
  assert.equal(asked, 3);
});

test("한 시간 넘게 못 받으면 옛 날씨를 지운다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  mock.method(console, "error", () => {});
  const seen = [];
  let asked = 0;
  const stop = watchWeather((weather) => seen.push(weather), async () => {
    if (asked++) throw new Error("끊김");
    return { weather: rain, checkAfterSeconds: 60 };
  });
  await settle();
  for (let minute = 1; minute <= 60; minute++) {
    t.mock.timers.tick(60_000);
    await settle();
  }
  assert.deepEqual(seen, [rain]);
  t.mock.timers.tick(60_000);
  await settle();
  assert.deepEqual(seen, [rain, null]);
  stop();
});
