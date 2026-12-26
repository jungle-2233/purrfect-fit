import test from "node:test";
import { checkArmholes, checkHems, dressAll } from "./test-dogs.mjs";

const dressed = dressAll("maltese-trim");

test("말티즈: 옆 사이즈와 배 밑단이 끊기지 않고 이어진다", () => checkHems(dressed));

test("말티즈: 앞다리 구멍이 양쪽에 하나씩이고 어깨 천이 남는다", () => checkArmholes(dressed));
