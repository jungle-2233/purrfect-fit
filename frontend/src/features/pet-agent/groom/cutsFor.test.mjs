// 견종과 털마다 실제로 하는 미용만 나오는지 본다. kind, curl, mm은 사진으로 만든 강아지에서 읽은 값이다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CUTS } from "../../../components/dog-3d/groom/cuts.js";
import { BREEDS } from "../../../entities/pet/breeds.ts";
import { cutsFor } from "./cutsFor.ts";

const dogs = {
  poodle: { kind: "made toy poodle", curl: 0.33, mm: 34 },
  bichon: { kind: "made bichon frise", curl: 0.35, mm: 28 },
  maltese: { kind: "made maltese", curl: 0.03, mm: 31 },
  pomeranian: { kind: "made pomeranian", curl: 0, mm: 37 },
  husky: { kind: "made siberian husky", curl: 0.01, mm: 27 },
  pug: { kind: "made pug", curl: 0.06, mm: 12 },
  lagotto: { kind: "made lagotto romagnolo", curl: 0.2, mm: 30 },
  afghan: { kind: "made afghan hound", curl: 0.01, mm: 45 },
  border: { kind: "made border terrier", curl: 0.02, mm: 18 },
};
const ids = (dog, breed = null) => cutsFor(dogs[dog], breed).ids;
const isCut = (id) => !CUTS[id].act; // 모양은 그대로인 손질이 아니라, 모양을 내는 컷인지

// 3D 강아지를 만드는 프로그램이 아는 견종의 이름
const table = readFileSync(new URL("../../../../../tools/dog-model/src/dog_maker/table.py", import.meta.url), "utf8");
const labels = [...table.matchAll(/^E\(\s*\[([^\]]+)\]/gm)].flatMap(([, names]) => [...names.matchAll(/"([^"]+)"/g)].map(([, name]) => name));
const furs = [{ curl: 0.3, mm: 30 }, { curl: 0.03, mm: 30 }, { curl: 0.003, mm: 40 }, { curl: 0.07, mm: 10 }]; // 곱슬, 긴 직모, 이중모, 단모

test("만들 수 있는 모든 견종에게, 프로필이 무엇이든 해 볼 미용이 있다", () => {
  assert.ok(labels.length > 150, `${labels.length}가지`);
  for (const label of labels)
    for (const fur of furs)
      for (const breed of [null, ...BREEDS.map(({ name }) => name)]) {
        const { ids: found, note } = cutsFor({ kind: `made ${label}`, ...fur }, breed), names = found.map((id) => CUTS[id].name);
        assert.ok(found.length > 0 && note, `${label}, ${breed}`);
        assert.equal(new Set(names).size, names.length, `${label}: 같은 이름이 둘이다`);
      }
});

test("어느 견종에게도 안 나오는 컷은 없다", () => {
  const all = labels.flatMap((label) => furs.flatMap((fur) => cutsFor({ kind: `made ${label}`, ...fur }, null).ids));
  assert.deepEqual([...new Set(all)].sort(), Object.keys(CUTS).sort());
});

test("견종마다 그 견종이 하는 컷만 나온다", () => {
  assert.ok(ids("poodle", "푸들").includes("broccoli"));
  assert.ok(ids("bichon", "비숑").filter(isCut).length >= 6);
  assert.ok(!ids("maltese", "말티즈").some((id) => ["helmet", "earPop", "broccoli", "continental"].includes(id)));
  assert.ok(ids("pomeranian", "포메라니안").includes("lion"));
});

test("프로필의 견종이 사진 속 강아지와 아주 다르면 사진을 따르고, 그렇게 했다고 알려 준다", () => {
  for (const breed of ["치와와", "퍼그", "시바견", "말티즈"]) {
    const { ids: found, note } = cutsFor(dogs.bichon, breed);
    assert.deepEqual(found, ids("bichon", "비숑"), breed);
    assert.ok(note.includes(breed) && note.includes("사진"), note);
  }
  assert.ok(!cutsFor(dogs.poodle, "비숑").note.includes("사진")); // 털이 비슷하면 보호자가 적은 견종을 믿는다
  assert.deepEqual(ids("poodle", "비숑"), ids("bichon", "비숑"));
});

test("모양을 낼 수 없는 강아지에게는 까닭과 실제로 하는 손질을 보여 준다", () => {
  for (const [dog, breed, word] of [["pug", "퍼그", "짧아"], ["husky", "기타", "속털"], ["afghan", "기타", "기르는"]]) {
    const { ids: found, note } = cutsFor(dogs[dog], breed);
    assert.ok(!found.some(isCut), dog);
    assert.ok(note.includes(word), note);
  }
  assert.deepEqual(ids("border"), ["hygiene"]); // 확인하지 못한 견종에게 비슷한 견종의 컷을 지어 주지 않는다
});

test("속털이 빽빽한 강아지에게는 바짝 밀지 말라고 알려 준다", () => {
  const note = (kind) => cutsFor({ kind: `made ${kind}`, curl: 0.003, mm: 40 }, null).note;
  for (const kind of ["pomeranian", "golden retriever", "bernese mountain dog", "samoyed"]) assert.ok(note(kind).includes("속털"), kind);
});

test("믹스와 견종을 모르는 강아지는 3D 강아지의 털로 고른다", () => {
  for (const breed of ["믹스", "기타", null]) {
    assert.deepEqual(ids("maltese", breed), ids("maltese", "말티즈"));
    assert.ok(ids("lagotto", breed).includes("teddy")); // 표에 없는 견종
    assert.ok(!ids("pug", breed).some(isCut));
  }
});
