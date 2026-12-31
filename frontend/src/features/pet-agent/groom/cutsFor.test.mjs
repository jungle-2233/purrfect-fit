// 견종과 털마다 맞는 컷만 나오는지 본다. kind, curl, mm은 사진으로 만든 강아지에서 읽은 값이다.
import assert from "node:assert/strict";
import test from "node:test";
import { CUTS } from "../../../components/dog-3d/groom/cuts.js";
import { cutsFor } from "./cutsFor.ts";

const dogs = {
  poodle: { kind: "made toy poodle", curl: 0.33, mm: 34 },
  maltese: { kind: "made maltese", curl: 0.03, mm: 31 },
  pomeranian: { kind: "made pomeranian", curl: 0, mm: 37 },
  husky: { kind: "made siberian husky", curl: 0.01, mm: 27 },
  pug: { kind: "made pug", curl: 0.01, mm: 6 },
  lagotto: { kind: "made lagotto romagnolo", curl: 0.2, mm: 30 },
  papillon: { kind: "made papillon", curl: 0.02, mm: 30 },
};
const ids = (dog, breed = null) => cutsFor(dogs[dog], breed).ids;

test("고른 컷은 모두 있는 컷이고, 어느 견종에게도 안 나오는 컷은 없다", () => {
  const all = ["푸들", "비숑", "말티즈", "시추", "요크셔테리어", "포메라니안"].flatMap((breed) => cutsFor(dogs.maltese, breed).ids);
  all.push(...cutsFor({ kind: "made schnauzer", curl: 0, mm: 30 }, "기타").ids);
  assert.deepEqual([...new Set(all)].sort(), Object.keys(CUTS).sort());
});

test("견종마다 그 견종이 하는 컷만 나온다", () => {
  assert.ok(ids("poodle", "푸들").includes("broccoli"));
  assert.ok(!ids("maltese", "말티즈").some((id) => ["helmet", "earPop", "broccoli", "continental"].includes(id)));
  assert.deepEqual(ids("pomeranian", "포메라니안"), ["teddy", "seal"]);
});

test("컷이 없는 견종에게는 컷 대신 까닭을 알려 준다", () => {
  for (const [dog, breed, word] of [["pug", "퍼그", "짧은"], ["husky", "기타", "속털"], ["papillon", "기타", "아직"], ["pomeranian", "시바견", "속털"]]) {
    const { ids: found, note } = cutsFor(dogs[dog], breed);
    assert.deepEqual(found, []);
    assert.ok(note.includes(word), note);
  }
});

test("믹스와 견종을 모르는 강아지는 3D 강아지의 털로 고른다", () => {
  for (const breed of ["믹스", "기타", null]) {
    assert.deepEqual(ids("maltese", breed), ids("maltese", "말티즈"));
    assert.ok(ids("lagotto", breed).includes("teddy"));
    assert.deepEqual(ids("pug", breed), []);
  }
});

test("말티푸는 털이 곱슬인지 곧은지에 따라 다르다", () => {
  assert.ok(ids("poodle", "말티푸").includes("earPop"));
  assert.ok(!ids("maltese", "말티푸").includes("earPop"));
});
