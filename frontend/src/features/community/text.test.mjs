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
const { agoText, ALL, consultStatus, filterPosts, isSimilarWeight, isWritten, petFacts, react, weightGapText } = await import("./text.ts");
const { addConsult, addFollowUp, addPhotoPost, deletePhotoPost, fetchConsults, fetchPhotoPosts, reportPhotoPost } = await import("./api.ts");

const dog = { petId: "p1", name: "콩이", breed: "maltese", weightKg: 4.3 };
const draft = { topic: "피부", title: "긁어요", body: "목을 긁어요" };

test("주제와 찾는 말로 글을 거른다", () => {
  const posts = [{ topic: "세탁", title: "니트 세탁", body: "줄었어요" }, { topic: "사이즈", title: "S와 M", body: "니트예요" }];
  assert.equal(filterPosts(posts, ALL, " 니트 ").length, 2);
  assert.equal(filterPosts(posts, ALL, "s와").length, 1);
  assert.equal(filterPosts(posts, "세탁", "니트").length, 1);
  assert.equal(filterPosts(posts, "사이즈", "세탁").length, 0);
});

test("모르는 견종과 몸무게는 뺀다", () => {
  assert.equal(petFacts(dog), "말티즈 4.3kg");
  assert.equal(petFacts({ breed: null, weightKg: 4 }), "4kg");
  assert.equal(petFacts({ breed: null, weightKg: null }), "");
});

test("쓴 시각을 짧게 보여 준다", () => {
  const now = new Date(2026, 11, 30, 12);
  const ago = (minutes) => agoText(new Date(now.getTime() - minutes * 60_000).toISOString(), now);
  assert.deepEqual([ago(0), ago(59), ago(60), ago(24 * 60)], ["방금", "59분 전", "1시간 전", "12월 29일"]);
});

test("빈칸뿐인 글과 너무 긴 글은 올리지 못한다", () => {
  assert.equal(isWritten(draft), true);
  assert.equal(isWritten({ ...draft, title: "  " }), false);
  assert.equal(isWritten({ ...draft, body: "가".repeat(501) }), false);
});

test("급한 상담은 수의사 답변이 있어도 병원 안내가 먼저다", () => {
  assert.equal(consultStatus({ isUrgent: true, aiAnswer: {}, vetAnswer: {} }).label, "병원 안내");
  assert.equal(consultStatus({ isUrgent: false, aiAnswer: {}, vetAnswer: {} }).label, "수의사 답변");
  assert.equal(consultStatus({ isUrgent: false, aiAnswer: null, vetAnswer: null }).label, "답변을 기다려요");
});

test("상담은 고른 대로 공개하고, 추가 질문은 한 번만 받는다", async () => {
  const [added] = await addConsult(draft, false, dog);
  assert.equal(added.isPublic, false);
  assert.equal("petName" in added, false);

  const mine = (await fetchConsults()).find(({ isMine, vetAnswer }) => isMine && vetAnswer);
  const after = await addFollowUp(mine.consultId, "더 궁금해요");
  assert.equal(after.find(({ consultId }) => consultId === mine.consultId).followUp, "더 궁금해요");
  await assert.rejects(addFollowUp(mine.consultId, "또 궁금해요"));
  await assert.rejects(addFollowUp(added.consultId, "답변 전이에요"));
});

test("몸무게 구간이 같으면 비슷한 아이다", () => {
  assert.equal(isSimilarWeight(4, 5.4), true);
  assert.equal(isSimilarWeight(3.9, 4), false);
  assert.equal(isSimilarWeight(5.5, 5.4), false);
  assert.equal(isSimilarWeight(null, 4), false);
  assert.equal(weightGapText("콩이", 4.3, 4.1), "콩이와 0.2kg 차이");
  assert.equal(weightGapText("봄", 4.3, 4.3), "봄과 몸무게가 같아요");
});

test("좋아요는 두 번 눌러도 한 번만 센다", () => {
  const liked = react({ isLiked: false, likeCount: 3 }, "like", true);
  assert.deepEqual(react(liked, "like", true), { isLiked: true, likeCount: 4 });
  assert.equal(react(liked, "like", false).likeCount, 3);
});

test("비슷한 아이의 사진이 먼저 나오고, 신고한 글은 사라진다", async () => {
  const names = async (pet) => (await fetchPhotoPosts(pet)).map(({ petName }) => petName);
  assert.deepEqual(await names(null), ["바다", "밤이", "하루"]);
  assert.deepEqual(await names(dog), ["밤이", "하루", "바다"]);

  await assert.rejects(addPhotoPost([], "사진이 없어요", dog));
  const mine = await addPhotoPost(["data:image/jpeg;base64,"], " ", dog);
  assert.equal(mine.content, null);
  assert.deepEqual(await names(dog), ["밤이", "하루", "콩이", "바다"]);

  await deletePhotoPost("example-bada"); // 남의 글은 지울 수 없다
  await deletePhotoPost(mine.postId);
  await assert.rejects(reportPhotoPost("example-haru", " "));
  await reportPhotoPost("example-haru", "광고예요");
  assert.deepEqual(await names(dog), ["밤이", "바다"]);
});
