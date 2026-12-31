// 실행: node --test src/features/community/text.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소와 확장자 없는 주소를 몰라서 src/ 아래 .ts 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { ALL_POSTS, isFound, petFacts, pickPosts, react, similarReason, waitingConsult } = await import("./text.ts");
const { askEveryVet, fetchMyConsults, fetchPosts, reportPost, setReaction } = await import("./api.ts");

const dog = { petId: "p1", name: "콩이", breed: "maltese", weightKg: 4.3 };
const post = (other) => ({ postId: "a", petName: "보리", breed: "poodle", weightKg: 20, content: null, products: [], likeCount: 0, isLiked: false, isSaved: false, isMine: false, ...other });
const names = async (view, pet = dog) => (await fetchPosts({ ...ALL_POSTS, ...view }, pet, 0, 50)).items.map(({ petName }) => petName);

test("모르는 견종과 몸무게는 뺀다", () => {
  assert.equal(petFacts(dog), "말티즈 · 4.3kg");
  assert.equal(petFacts({ breed: null, weightKg: 4 }), "4kg");
  assert.equal(petFacts({ breed: null, weightKg: null }), "");
});

test("견종이나 몸무게 가운데 하나만 비슷해도 비슷한 친구다", () => {
  assert.equal(similarReason(dog, post({ breed: "maltese" })), "콩이와 견종이 같아요");
  assert.equal(similarReason(dog, post({ weightKg: 5.4 })), "콩이와 몸무게가 비슷해요");
  assert.equal(similarReason(dog, post({ breed: "maltese", weightKg: 4 })), "콩이와 견종이 같고 몸무게도 비슷해요");
  assert.equal(similarReason(dog, post({ weightKg: 5.5 })), null);
  assert.equal(similarReason(dog, post({ weightKg: null })), null);
  assert.equal(similarReason({ ...dog, breed: "mix" }, post({ breed: "mix" })), null);
  assert.equal(similarReason({ ...dog, breed: null }, post({ breed: null })), null);
  assert.equal(similarReason(dog, post({ breed: "maltese", isMine: true })), null);
  assert.equal(similarReason(null, post()), null);
});

test("말하듯 써도 글과 상품에서 찾는다", () => {
  const walk = post({ content: "산책했어요", products: [{ name: "겨울 패딩" }] });
  assert.equal(isFound("산책 옷 입은 사진 보여줘", walk), true);
  assert.equal(isFound("푸들 패딩", walk), true);
  assert.equal(isFound("산책 우비", walk), false);
  assert.equal(isFound("사진", walk), false); // 뺄 말만 있으면 그 말 그대로 찾는다
  assert.equal(isFound("", walk), true);
});

test("인기순은 좋아요가 많은 글이 먼저고, 같으면 최신순이다", () => {
  const posts = [post({ postId: "a", likeCount: 1 }), post({ postId: "b", likeCount: 5 }), post({ postId: "c", likeCount: 1 })];
  assert.deepEqual(pickPosts(posts, { ...ALL_POSTS, sort: "popular" }, null).map(({ postId }) => postId), ["b", "a", "c"]);
});

test("좋아요는 두 번 눌러도 한 번만 센다", () => {
  const liked = react({ isLiked: false, likeCount: 3 }, "like", true);
  assert.deepEqual(react(liked, "like", true), { isLiked: true, likeCount: 4 });
  assert.equal(react(liked, "like", false).likeCount, 3);
});

test("글을 나눠 불러오고, 저장한 글만 보고, 신고한 글은 사라진다", async () => {
  const first = await fetchPosts(ALL_POSTS, null, 0, 5);
  const rest = await fetchPosts(ALL_POSTS, null, 5, 50);
  assert.deepEqual([first.items.length, first.hasMore, rest.hasMore], [5, true, false]);
  assert.equal(new Set([...first.items, ...rest.items].map(({ postId }) => postId)).size, 5 + rest.items.length);

  assert.deepEqual(await names({ who: "saved" }), []);
  await setReaction("example-haru", "save", true);
  assert.deepEqual(await names({ who: "saved" }), ["하루"]);

  await assert.rejects(reportPost("example-haru", " "));
  await reportPost("example-haru", "광고예요");
  assert.equal((await names({})).includes("하루"), false);
});

test("답변을 기다리는 상담이 있을 때만 상담 카드를 보여 준다", () => {
  assert.equal(waitingConsult([]), undefined);
  assert.equal(waitingConsult([{ consultId: "a", isAnswered: true }]), undefined);
  assert.equal(waitingConsult([{ consultId: "a", isAnswered: true }, { consultId: "b", isAnswered: false }]).consultId, "b");
});

test("고른 상담만 다른 수의사에게도 보낸다", async () => {
  const [waiting, other] = await fetchMyConsults();
  const after = await askEveryVet(waiting.consultId);
  assert.deepEqual(after.map(({ sentTo }) => sentTo), ["everyone", other.sentTo]);
});
