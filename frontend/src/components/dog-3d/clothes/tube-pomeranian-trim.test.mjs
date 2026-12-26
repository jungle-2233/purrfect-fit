import test from "node:test";
import { checkArmholes, checkHems, checkSleeves, dressAll } from "./test-dogs.mjs";

const dressed = dressAll("pomeranian-trim");

test("짧은 털 포메라니안: 옆 사이즈와 배 밑단이 끊기지 않고 이어진다", () => checkHems(dressed));

test("짧은 털 포메라니안: 앞다리 구멍이 양쪽에 하나씩이고 어깨 천이 남는다", () => checkArmholes(dressed));

test("짧은 털 포메라니안: 작은 옷도 소매가 사라지지 않는다", () => checkSleeves(dressed));
