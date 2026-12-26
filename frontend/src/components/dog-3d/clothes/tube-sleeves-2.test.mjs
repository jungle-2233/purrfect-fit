// 품종 강아지를 세 파일에 나눠 동시에 돌린다. 이 파일은 2번째 묶음이다.
import test from "node:test";
import { checkSleeves, DOGS } from "./test-dogs.mjs";

for (const id of DOGS.filter((_, i) => i % 3 === 1))
  test(`${id}: 작은 옷도 소매가 사라지지 않는다`, () => checkSleeves(id));
