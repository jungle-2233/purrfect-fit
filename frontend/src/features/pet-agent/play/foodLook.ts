import type { FoodLook } from "@/components/dog-3d/AnimatedDogViewer";

// 상품마다 3D를 만들지 않고, 이름에서 음식의 종류와 원료를 찾아 비슷한 모양과 색을 고른다. 판정에는 쓰지 않는다.
// 위에서부터 먼저 맞는 것을 쓴다. "닭가슴살 스틱"은 육포가 아니라 스틱이다.
const KINDS: [RegExp, FoodLook["kind"]][] = [
  [/동결|에프디|\bFD\b|에어드라이/, "cube"],
  [/짜먹는|퓨레|죽(?![가-힣])|스튜|수프|스프|[탕국](?=[\s\d(]|$)|화식|습식|주식캔|미니캔|통조림|캔(?![가-힣])|파우치|유동식|우유|산양유|분유|파우더|토핑/, "bowl"],
  [/스틱|껌|츄|덴탈/, "stick"],
  [/육포|[저져]키|사사미|텐더|필렛|가슴살|안심|말랭이/, "jerky"],
  [/비스[킷켓]|비스코티|쿠키|과자|견빵/, "biscuit"],
];
const TONES: [RegExp, FoodLook["tone"]][] = [
  [/연어|살몬/, "salmon"],
  [/오리(?!지널|엔탈|진)/, "duck"],
  [/닭|치킨|칠면조|터키|삼계/, "chicken"],
  [/소고기|쇠고기|한우|비프|양고기|램|사슴|캥거루|돼지|포크/, "beef"],
  [/북어|황태|명태|대구|참치|생선|열빙어|오징어|멸치|흰살/, "fish"],
  [/고구마|호박|바나나|치즈|당근/, "yellow"],
  [/채소|야채|클로렐라|스피루리나|그린/, "green"],
];
const NOT_FOOD = /사료통|휴지통|처리통|밀폐|스쿱(?!\d)|계량|젖병|약통|티슈|샴푸|세정제|탈취제|보습제|패치|홀더|카라|산소|장난감|치약|모기|기피제|의약외품/;

/** 이름에 먼저 나오는 원료 */
function firstTone(text: string) {
  const [first] = TONES.map(([words, tone]) => ({ tone, at: text.search(words) })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at);
  return first?.tone ?? "plain";
}

/** 강아지 앞에 떨어뜨릴 음식. 먹는 것이 아니면 null이다. */
export function foodLook({ name, category }: { name: string; category: string }): FoodLook | null {
  const text = name.replace(/\[[^\]]*\]/g, " ").split("+")[0]; // "사료 3kg+습식 1개"처럼 덤이 붙은 이름은 앞의 것만 본다
  if (NOT_FOOD.test(text)) return null;
  const isDry = category === "food" && /사료|\d\s?kg/i.test(text) && !/화식|습식|주식캔|파우치|스튜/.test(text);
  const kind = isDry ? undefined : KINDS.find(([words]) => words.test(text))?.[1];
  return {
    kind: kind ?? (category === "food" ? "kibble" : "cube"),
    tone: firstTone(text),
  };
}
