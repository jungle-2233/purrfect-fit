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
const { addHashtags, ALL_POSTS, draftProblem, isFound, moveItem, petFacts, pickPosts, react, similarReason, suggestHashtags, activeConsult } = await import("./text.ts");
const { askEveryVet, createPost, deletePost, fetchMyPosts, fetchPosts, fetchTaggable, reportPost, sendConsult, setReaction } = await import("./api.ts");

const dog = { petId: "p1", name: "콩이", breed: "maltese", weightKg: 4.3 };
const post = (other) => ({ postId: "a", petName: "보리", breed: "poodle", weightKg: 20, content: null, hashtags: [], products: [], likeCount: 0, isLiked: false, isSaved: false, isMine: false, ...other });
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
  assert.equal(isFound("#첫산책", post({ hashtags: ["첫산책"] })), true);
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
  assert.equal(activeConsult([{ consultId: "a", status: "done" }]), undefined);
  assert.equal(activeConsult([{ consultId: "a", status: "sent" }, { consultId: "b", status: "answered" }]).consultId, "b");
  assert.equal(activeConsult([{ consultId: "a", status: "done" }, { consultId: "b", status: "taken" }]).consultId, "b");
});

test("고른 상담만 다른 수의사에게도 보낸다", async () => {
  const { consultId } = await sendConsult("어제부터 토해요", { isUrgent: false, text: "답", source: null }, "example-vet-a", false);
  const after = await askEveryVet(consultId);
  assert.deepEqual(after.map(({ sentTo }) => sentTo), ["everyone", "regular"]);
});

test("사진이 없거나 배송이 끝나지 않은 상품이면 올릴 수 없다", () => {
  const draft = { photos: ["a"], content: "", hashtags: [], purchase: null };
  assert.equal(draftProblem(draft), null);
  assert.ok(draftProblem({ ...draft, photos: [] }));
  assert.ok(draftProblem({ ...draft, photos: Array(6).fill("a") }));
  assert.ok(draftProblem({ ...draft, content: "가".repeat(501) }));
  assert.ok(draftProblem({ ...draft, hashtags: Array(11).fill("a") }));
  assert.ok(draftProblem({ ...draft, purchase: { status: "shipping" } }));
  assert.equal(draftProblem({ ...draft, purchase: { status: "delivered" } }), null);
});

test("올린 글은 지금 견종과 몸무게로 맨 앞에 남고, 내 글만 지울 수 있다", async () => {
  const bought = await fetchTaggable();
  assert.ok(bought.length > 0 && bought.every(({ status }) => status === "delivered"));
  await createPost(dog, { photos: ["data:a"], content: "  첫 산책!  ", hashtags: ["첫산책"], purchase: bought[0] });
  const [mine] = await fetchMyPosts();
  assert.deepEqual([mine.petName, mine.breed, mine.weightKg, mine.content], ["콩이", "maltese", 4.3, "첫 산책!"]);
  assert.equal(mine.products[0].productId, bought[0].product.productId);
  const [first, friend] = (await fetchPosts(ALL_POSTS, dog, 0, 2)).items;
  assert.equal(first.postId, mine.postId);
  await deletePost(friend.postId);
  assert.equal((await fetchPosts(ALL_POSTS, dog, 1, 1)).items[0].postId, friend.postId);
  await deletePost(mine.postId);
  assert.deepEqual(await fetchMyPosts(), []);
});

test("해시태그는 낱말로 나누고, 겹치면 한 번만, 10개까지 넣는다", () => {
  assert.deepEqual(addHashtags(["산책"], "#첫산책! 산책, 말티즈"), ["산책", "첫산책", "말티즈"]);
  assert.deepEqual(addHashtags([], " #!, "), []);
  assert.equal(addHashtags([], "a b c d e f g h i j k").length, 10);
});

test("글과 견종에서 해시태그를 추천하고, 넣은 것은 빼고 준다", () => {
  assert.deepEqual(suggestHashtags(dog, "새 패딩 입고 첫 산책!", null, []), ["겨울패딩", "산책룩", "말티즈"]);
  assert.deepEqual(suggestHashtags(dog, "", null, ["말티즈"]), ["댕댕이일상", "오늘의옷"]);
});

test("사진 순서를 앞뒤로 옮긴다", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
});
