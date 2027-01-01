import assert from "node:assert/strict";
import test from "node:test";

const { bandLabel, EMPTY_EXTRA, toServiceForm, toServiceInput } = await import("./serviceForm.ts");
const { hoursError, periodText, toPeriod } = await import("./placeHours.ts");
const { EMPTY_ADDRESS, findAddresses, toAddressUpdate } = await import("./placeAddress.ts");
const { currentServices, placeTodos, servicesLabel } = await import("./placeTodos.ts");

const bands = [
  { maxKg: "5", price: "45,000", minutes: "90" },
  { maxKg: "10", price: "60000", minutes: "120" },
];
const cut = (values = {}) => ({ ...toServiceForm("grooming"), name: " 전체 미용 ", bands, ...values });
const extra = (values) => ({ ...EMPTY_EXTRA, name: "추가금", amount: "10000", ...values });

test("체중 구간은 앞 구간의 끝에서 이어진다", () => {
  const { input } = toServiceInput(cut());
  assert.equal(input.name, "전체 미용");
  assert.deepEqual(input.weightPricing, [
    { overKg: null, maxKg: 5, price: 45000, durationMinutes: 90 },
    { overKg: 5, maxKg: 10, price: 60000, durationMinutes: 120 },
  ]);
});

test("마지막 구간만 체중을 비울 수 있다", () => {
  const last = [bands[0], { ...bands[1], maxKg: "" }];
  assert.equal(toServiceInput(cut({ bands: last })).input.weightPricing[1].maxKg, null);
  assert.match(toServiceInput(cut({ bands: [...last].reverse() })).error, /1번째 체중 구간/);
  assert.match(toServiceInput(cut({ bands: [...bands].reverse() })).error, /2번째 체중 구간/);
  assert.match(toServiceInput(cut({ bands: [{ ...bands[0], maxKg: "오" }] })).error, /체중/);
});

test("전 체중 같은 가격이면 구간을 보내지 않는다", () => {
  const { input } = toServiceInput(cut({ isFlat: true }));
  assert.deepEqual([input.price, input.durationMinutes, input.weightPricing], [45000, 90, null]);
});

test("객실은 객실 수가 필요하고 시간은 보내지 않는다", () => {
  const room = { ...cut({ extras: [extra({ minutes: "30", isPerNight: true })] }), serviceType: "hotel" };
  assert.match(toServiceInput(room).error, /객실 수/);
  const { input } = toServiceInput({ ...room, capacity: "3" });
  assert.equal(input.weightPricing[0].durationMinutes, null);
  assert.deepEqual([input.extraOptions[0].extraMinutes, input.extraOptions[0].isPerNight], [null, true]);
});

test("추가금은 받는 때에 맞는 값만 보낸다", () => {
  const [coat, breed, onsite] = toServiceInput(cut({
    extras: [
      extra({ when: "double_coat", amountType: "hourly", breedCodes: ["pug"], startsOn: "2027-01-01" }),
      extra({ when: "breed", breedCodes: ["poodle"] }),
      extra({ when: "onsite", amountType: "hourly" }),
    ],
  })).input.extraOptions;
  assert.deepEqual(
    [coat.applyMode, coat.autoRule, coat.amountType, coat.breedCodes, coat.startsOn],
    ["auto", "double_coat", "fixed", [], null],
  );
  assert.deepEqual([breed.applyMode, breed.breedCodes], ["auto", ["poodle"]]);
  assert.deepEqual([onsite.applyMode, onsite.autoRule, onsite.amountType], ["onsite", null, "hourly"]);
  assert.match(toServiceInput(cut({ extras: [extra({ when: "breed" })] })).error, /견종/);
  assert.match(toServiceInput(cut({ extras: [extra({ when: "date_range" })] })).error, /첫날/);
});

test("저장한 메뉴를 열었다 그대로 저장하면 값이 같다", () => {
  const { input } = toServiceInput(cut({ extras: [extra({ id: "a", when: "date_range", startsOn: "2027-02-06", endsOn: "2027-02-09" })] }));
  const saved = { ...input, serviceId: "s", price: 45000, weightPricing: [{ ...input.weightPricing[0], overKg: 1 }, input.weightPricing[1]] };
  assert.deepEqual(toServiceInput(toServiceForm("grooming", saved)).input, { ...input, weightPricing: saved.weightPricing });
});

test("체중 구간 이름", () => {
  assert.equal(bandLabel(null, 5), "5kg까지");
  assert.equal(bandLabel(5, 10), "5kg 넘고 10kg까지");
  assert.equal(bandLabel(25, null), "25kg 넘으면");
  assert.equal(bandLabel(null, null), "모든 체중");
});

test("영업시간은 서버와 같은 기준으로 막는다", () => {
  const day = (values) => [{ weekday: 0, open: "10:00", close: "19:00", breaks: [], ...values }];
  assert.equal(hoursError(day()), undefined);
  assert.equal(hoursError(day({ breaks: [{ start: "13:00", end: "14:00" }] })), undefined);
  assert.equal(hoursError(day({ breaks: [{ start: "10:00", end: "18:59" }] })), undefined);
  assert.match(hoursError([]), /하나 이상/);
  assert.match(hoursError(day({ close: "09:00" })), /늦어야/);
  assert.match(hoursError(day({ breaks: [{ start: "", end: "" }] })), /적거나 지워/);
  assert.match(hoursError(day({ breaks: [{ start: "18:00", end: "20:00" }] })), /쉬는 시간/);
  assert.match(hoursError(day({ breaks: [{ start: "14:00", end: "19:00" }, { start: "10:00", end: "14:00" }] })), /쉬는 시간뿐/);
});

test("휴무는 마지막 날까지 한국 시간으로 저장하고 같은 날짜로 보여 준다", () => {
  const period = toPeriod("2027-02-06", "2027-02-08");
  assert.deepEqual(period, { startsAt: "2027-02-05T15:00:00.000Z", endsAt: "2027-02-08T15:00:00.000Z" });
  assert.equal(periodText(period), "2027.2.6 ~ 2027.2.8");
  assert.equal(periodText(toPeriod("2027-02-06", "2027-02-06")), "2027.2.6");
});

test("할 일은 모르는 항목도 빠뜨리지 않는다", () => {
  const todos = placeTodos({ categories: ["hotel"], missing: ["주소", "영업시간", "객실", "새 항목"] });
  assert.deepEqual(todos.map((todo) => todo.missing), [["주소", "새 항목"], ["영업시간"], ["객실"]]);
  assert.equal(servicesLabel(["grooming"]), "메뉴 · 요금");
});

test("업종을 바꾸기 전의 메뉴는 보여 주지 않는다", () => {
  const services = [{ serviceType: "grooming", isActive: false }, { serviceType: "hotel", isActive: false }];
  assert.deepEqual(currentServices({ categories: ["grooming"], services }), [services[0]]);
});

test("사진에서 읽은 초안은 못 읽은 칸을 채워야 저장할 수 있다", () => {
  const draft = {
    serviceType: "hotel", name: "스탠다드", price: null, durationMinutes: null, extraOptions: [],
    weightPricing: [
      { label: "소형견", overKg: null, maxKg: 5, price: 35000, durationMinutes: null },
      { label: "중형견", overKg: 5, maxKg: null, price: null, durationMinutes: null },
    ],
  };
  const form = toServiceForm("hotel", draft);
  assert.equal(form.isActive, true);
  assert.deepEqual(form.bands.map((band) => [band.label, band.maxKg, band.price]), [["소형견", "5", "35000"], ["중형견", "", ""]]);
  assert.match(toServiceInput(form).error, /객실 수/);
  assert.match(toServiceInput({ ...form, capacity: "3" }).error, /2번째 체중 구간의 가격/);
  const filled = { ...form, capacity: "3", bands: [form.bands[0], { ...form.bands[1], price: "45000" }] };
  assert.deepEqual(toServiceInput(filled).input.weightPricing, [
    { overKg: null, maxKg: 5, price: 35000, durationMinutes: null },
    { overKg: 5, maxKg: null, price: 45000, durationMinutes: null },
  ]);
});

function fakeSdk(status, results = []) {
  class Geocoder {
    addressSearch(_query, callback) { callback(results, status); }
  }
  return { services: { Status: { OK: "OK", ZERO_RESULT: "ZERO_RESULT", ERROR: "ERROR" }, Geocoder } };
}

test("주소 검색은 번지까지 있는 주소만 좌표로 바꾼다", async () => {
  const sdk = fakeSdk("OK", [
    { address_name: "서울 강남구", address_type: "REGION", x: "127.0", y: "37.5" },
    { address_name: "서울 강남구 테헤란로 152", address_type: "ROAD_ADDR", x: "127.036", y: "37.5" },
  ]);
  assert.deepEqual(await findAddresses(sdk, "테헤란로 152"), [
    { address: "서울 강남구 테헤란로 152", latitude: 37.5, longitude: 127.036 },
  ]);
  assert.deepEqual(await findAddresses(fakeSdk("ZERO_RESULT"), "없는 주소"), []);
  await assert.rejects(findAddresses(fakeSdk("ERROR"), "주소"));
});

test("주소는 고른 뒤에만 좌표와 함께 보낸다", () => {
  const picked = { address: "서울 강남구 테헤란로 152", latitude: 37.5, longitude: 127.036 };
  assert.deepEqual(toAddressUpdate({ ...EMPTY_ADDRESS, query: "테헤란로" }), {});
  assert.deepEqual(toAddressUpdate({ query: "", picked, detail: " 2층 " }), { ...picked, address: "서울 강남구 테헤란로 152 2층" });
  assert.deepEqual(toAddressUpdate({ query: "", picked, detail: "" }), picked);
});
