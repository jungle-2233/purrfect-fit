import type { DogAllergy, IngredientRow, Verdict } from "./types";

// shortcut: 백엔드가 없어 알레르기 판정을 임시로 프론트에서 한다. 판정 API가 생기면 이 파일의 원료 사전, 규칙, 테스트를
// 백엔드로 옮기고, 화면은 API가 준 결과만 보여 주도록 수정해야 한다.

// 같은 원료의 다른 이름. 띄어쓰기 없이 소문자로 적는다. 여기에 없는 이름은 '미확인'이 된다.
// shortcut: 예시 상품에 필요한 만큼만 있다. 실제 상품 데이터가 들어오면 원료 사전을 늘린다.
const ALIASES: Record<string, string[]> = {
  닭: ["닭", "닭고기", "닭가슴살", "닭안심", "치킨", "계육", "chicken"],
  오리: ["오리", "오리고기", "duck"],
  칠면조: ["칠면조", "칠면조고기", "turkey"],
  소: ["소", "소고기", "쇠고기", "우육", "beef"],
  돼지: ["돼지", "돼지고기", "돈육", "pork"],
  양: ["양", "양고기", "lamb"],
  연어: ["연어", "salmon"],
  참치: ["참치", "tuna"],
  계란: ["계란", "달걀", "난황", "난백", "egg"],
  우유: ["우유", "milk"],
  밀: ["밀", "밀가루", "소맥분", "wheat"],
  옥수수: ["옥수수", "옥수수전분", "corn"],
  쌀: ["쌀", "쌀가루", "rice"],
  대두: ["대두", "soy", "soybean"],
  고구마: ["고구마"],
  감자: ["감자", "감자전분"],
  완두콩: ["완두콩", "완두"],
  당근: ["당근"],
  단호박: ["단호박"],
  타피오카: ["타피오카", "타피오카전분"],
  로즈마리: ["로즈마리", "로즈마리추출물"],
  글리세린: ["식물성글리세린"],
};

// 고기와 생선은 이름 뒤에 부위나 가공품이 붙어도 같은 원료다. 예: 닭 지방, 소고기 분말, 연어 오일
// "닭새우"처럼 다른 원료일 수 있어, 앞 글자만 보지 않고 아래 낱말이 붙은 이름만 넣는다.
const ANIMALS = ["닭", "오리", "칠면조", "소", "돼지", "양", "연어", "참치"];
const BODY_PARTS = ["지방", "기름", "오일", "간", "심장", "껍질", "연골", "뼈", "육수", "분말", "fat", "oil", "liver", "meal"];
for (const animal of ANIMALS) {
  ALIASES[animal].push(...ALIASES[animal].flatMap((alias) => BODY_PARTS.map((part) => alias + part)));
}

// 닭 알레르기가 있을 때 계란도 피해야 하는지는 팀이 정하지 않았다. 정할 때까지 '미확인'으로 둔다.
const UNDECIDED: Record<string, string[]> = { 닭: ["계란"] };

const NAMES = new Map(Object.entries(ALIASES).flatMap(([name, aliases]) => aliases.map((alias) => [alias, name])));
const ORIGIN = /^(국내|국|수입|미국|호주|뉴질랜드|캐나다|중국|태국|베트남|노르웨이|칠레)산$/;
const PERCENT = /\d+(\.\d+)?\s*%/g;
const NOT_LISTED = /(참조|참고|별도\s*표기)/;

function normalize(text: string): string {
  return text.normalize("NFC").replace(PERCENT, "").replace(/\s/g, "").toLowerCase();
}

export function nameOnly(raw: string): string {
  return raw.replace(PERCENT, "").replace(/\s+/g, " ").trim();
}

/** 괄호 밖의 쉼표에서만 나눈다. "육류(닭, 오리)"는 한 줄로 남는다. */
export function splitIngredients(raw: string | null): string[] {
  if (!raw) return [];
  const items = [""];
  let depth = 0;
  for (const char of raw) {
    if ("([{（".includes(char)) depth += 1;
    if (")]}）".includes(char)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ",，、;/\n".includes(char)) items.push("");
    else items[items.length - 1] += char;
  }
  const names = items.map((item) => item.trim()).filter(Boolean);
  return names.every((name) => NOT_LISTED.test(name)) ? [] : names;
}

/** 괄호 안팎의 이름을 모두 꺼낸다. 원산지와 비율은 원료가 아니라서 뺀다. */
function partsOf(raw: string): string[] {
  return raw
    .split(/[()[\]{}（），,、;/\n]/)
    .map(normalize)
    .filter((part) => part && !ORIGIN.test(part));
}

function readRow(raw: string, allergies: string[]): IngredientRow & { found: string[] } {
  const parts = partsOf(raw);
  const names = parts.map((part) => NAMES.get(part) ?? null);
  const readAs = names.length > 0 && !names.includes(null) ? [...new Set(names)].join(", ") : null;

  const found = allergies.filter((allergy) => {
    const target = NAMES.get(normalize(allergy)) ?? normalize(allergy);
    return parts.some((part, index) => (names[index] ?? part) === target);
  });
  if (found.length > 0) return { raw, readAs: readAs ?? found.join(", "), mark: "has", found };

  const isSure =
    readAs !== null &&
    allergies.every((allergy) => {
      const target = NAMES.get(normalize(allergy));
      return target && !names.some((name) => name && UNDECIDED[target]?.includes(name));
    });
  return { raw, readAs, mark: isSure ? "none" : "check", found };
}

/** dog가 null이면 프로필이 없는 것이다. */
export function judge(rawIngredients: string | null, dog: DogAllergy | null): { verdict: Verdict; rows: IngredientRow[] } {
  const items = splitIngredients(rawIngredients);
  const allergies = dog?.allergyStatus === "has" ? dog.allergies.filter((allergy) => allergy.trim()) : [];
  const unreadable = rawIngredients?.trim() || "적혀 있지 않음";
  const fixedRows = (mark: IngredientRow["mark"]): IngredientRow[] =>
    items.length > 0
      ? items.map((raw) => ({ raw, readAs: readRow(raw, []).readAs, mark }))
      : [{ raw: unreadable, readAs: null, mark }];

  if (dog?.allergyStatus === "none") return { verdict: { status: "noAllergy" }, rows: fixedRows("none") };
  if (allergies.length === 0) return { verdict: { status: "unknownDog" }, rows: fixedRows("unknown") };
  if (items.length === 0) {
    return { verdict: { status: "check", reason: "unreadable", names: [] }, rows: fixedRows("check") };
  }

  const read = items.map((raw) => readRow(raw, allergies));
  const has = read.filter((row) => row.mark === "has");
  const check = read.filter((row) => row.mark === "check");
  const rows = [...has, ...check, ...read.filter((row) => row.mark === "none")].map(({ raw, readAs, mark }) => ({ raw, readAs, mark }));

  if (has.length > 0) {
    const found = allergies.filter((allergy) => has.some((row) => row.found.includes(allergy)));
    return { verdict: { status: "has", allergies: found, names: has.map((row) => nameOnly(row.raw)) }, rows };
  }
  if (check.length > 0) {
    const unknownAllergies = allergies.filter((allergy) => !NAMES.has(normalize(allergy)));
    return {
      verdict:
        unknownAllergies.length > 0
          ? { status: "check", reason: "allergy", names: unknownAllergies }
          : { status: "check", reason: "ingredient", names: check.map((row) => nameOnly(row.raw)) },
      rows,
    };
  }
  return { verdict: { status: "safe", count: items.length }, rows };
}
