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
const { addHashtags, draftProblem, feedView, findLabel, findPath, moveItem, petFacts, react, similarReasons, suggestHashtags, activeConsult, todayNews } = await import("./text.ts");
const { askEveryVet, createPost, fetchMyPosts, fetchMyShelf, fetchPosts, fetchTaggable, recognizeProduct, sendConsult } = await import("./api.ts");

const dog = { petId: "p1", name: "콩이", breed: "maltese", weightKg: 4.3 };

/** 서버 대신 정해 둔 답을 차례로 주고, 받은 요청을 남긴다. */
function serve(...answers) {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return Response.json(answers.shift());
  };
  return requests;
}

test("모르는 견종과 몸무게는 뺀다", () => {
  assert.equal(petFacts(dog), "말티즈 · 4.3kg");
  assert.equal(petFacts({ breed: null, weightKg: 4 }), "4kg");
  assert.equal(petFacts({ breed: null, weightKg: null }), "");
});

test("서버가 알려 준 비슷한 점을 말로 바꾼다", () => {
  const post = { breed: "maltese", weightKg: 4.6, similarBy: ["breed", "weight"] };
  assert.deepEqual(similarReasons(dog, post), ["같은 말티즈", "0.3kg 차이"]);
  assert.deepEqual(similarReasons(dog, { ...post, weightKg: 4.3, similarBy: ["weight"] }), ["몸무게가 같아요"]);
  assert.deepEqual(similarReasons(dog, { ...post, similarBy: [] }), []);
  assert.deepEqual(similarReasons(null, post), []);
});

test("말에서 찾을 것만 남겨 주소에 적는다", () => {
  assert.deepEqual(["산책 옷 입은 사진 보여줘", "우비만 보여줘", "사진 보여줘"].map(findLabel), ["산책 옷", "우비", "사진 보여줘"]);
  assert.equal(findPath([]), "/community");
  assert.equal(findPath([], true), "/community?write=photo");
  assert.deepEqual(new URL(findPath(["산책 옷", "a&b"], true), "http://a").searchParams.getAll("find"), ["산책 옷", "a&b"]);
});

test("같은 상품을 고른 친구, 닮은 친구, 첫 사진 차례로 소식을 말한다", () => {
  const post = (petName, similarBy, ...ids) => ({ petName, similarBy, products: ids.map((productId) => ({ productId, name: "겨울 패딩" })) });
  const friends = [post("보리", ["breed"]), post("구름", [], "a")];
  const same = todayNews("콩이", friends, [{ productId: "a" }]);
  assert.deepEqual([same.title, same.detail, same.post], ["구름이 콩이랑 같은\n상품을 골랐어요", "겨울 패딩", friends[1]]);
  assert.equal(todayNews("콩이", friends, []).title, "콩이랑 닮은 보리의\n사진이 올라왔어요");
  assert.equal(todayNews("콩이", [friends[1]], []).title, "구름의 사진이\n올라왔어요");
  assert.equal(todayNews("콩이", [], []).post, undefined);
});

test("좋아요는 두 번 눌러도 한 번만 센다", () => {
  const liked = react({ isLiked: false, likeCount: 3 }, "like", true);
  assert.deepEqual(react(liked, "like", true), { isLiked: true, likeCount: 4 });
  assert.equal(react(liked, "like", false).likeCount, 3);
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

test("저장한 사진을 보다가 찾으면 모든 글에서 찾는다", () => {
  const saved = { who: "saved", sort: "popular" };
  assert.deepEqual(feedView(saved, "산책 옷"), { who: "all", sort: "popular", query: "산책 옷" });
  assert.deepEqual(feedView(saved, ""), { ...saved, query: "" });
  assert.equal(feedView({ who: "similar", sort: "latest" }, "산책 옷").who, "similar");
});

test("글은 50개씩 나눠 이어서 불러온다", async () => {
  const page = (count, hasMore) => ({ posts: Array(count).fill({ postId: "a" }), hasMore });
  const requests = serve(page(50, true), page(10, true));
  const { items, hasMore } = await fetchPosts({ who: "similar", sort: "popular", query: "첫 산책" }, dog, 5, 60);
  assert.deepEqual([items.length, hasMore], [60, true]);
  const [first, second] = requests.map(({ url }) => Object.fromEntries(new URL(url, "http://localhost").searchParams));
  assert.deepEqual(first, { who: "similar", sort: "popular", query: "첫 산책", petId: "p1", offset: "5", limit: "50" });
  assert.deepEqual([second.offset, second.limit], ["55", "10"]);

  serve(page(50, true), page(0, true)); // 그사이 글이 지워져도 끝없이 부르지 않는다
  assert.equal((await fetchMyPosts()).length, 50);
});

test("사진 순서와 해시태그, 산 상품을 담아 올린다", async () => {
  const requests = serve({});
  const photo = (text) => `data:image/jpeg;base64,${btoa(text)}`;
  await createPost("post-1", "p1", { photos: [photo("one"), photo("two")], content: "첫 산책!", hashtags: ["첫산책", "말티즈"], purchase: { orderItemId: "o1" } });
  const { body, method } = requests[0];
  assert.equal(method, "POST");
  assert.deepEqual(["postId", "petId", "content"].map((key) => body.get(key)), ["post-1", "p1", "첫 산책!"]);
  assert.deepEqual([body.getAll("hashtags"), body.getAll("orderItemIds")], [["첫산책", "말티즈"], ["o1"]]);
  assert.deepEqual(await Promise.all(body.getAll("files").map((file) => file.text())), ["one", "two"]);
});

test("AI가 찾은 주문 상품을 내 배송 완료 상품에서 고른다", async () => {
  const bought = [{ orderItemId: "o1", status: "shipping" }, { orderItemId: "o2", status: "delivered" }];
  serve(bought);
  assert.deepEqual(await fetchTaggable(), [bought[1]]);
  serve({ orderItemId: "o2" }, bought);
  assert.deepEqual(await recognizeProduct("data:image/jpeg;base64,"), bought[1]);
  serve({ orderItemId: null });
  assert.equal(await recognizeProduct("data:image/jpeg;base64,"), null);
});

test("이미 사진을 올린 상품을 가려낸다", async () => {
  serve([{ productId: "a", status: "delivered" }, { productId: "b", status: "delivered" }], { posts: [{ products: [{ productId: "a" }] }], hasMore: false });
  assert.deepEqual((await fetchMyShelf()).map(({ isPosted }) => isPosted), [true, false]);
});
