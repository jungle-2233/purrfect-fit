import test from "node:test";
import { checkHems } from "./test-dogs.mjs";

test("콩이: 옆 사이즈와 배 밑단이 끊기지 않고 이어진다", () => checkHems("curly-white"));
