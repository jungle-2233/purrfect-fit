import assert from "node:assert/strict";
import test from "node:test";

const {
  formatReviewAnswerTag,
  deriveReviewTags,
  hasReviewFitIssue,
  formatReviewSource,
  formatBreedLabel,
  formatPetProfile,
} = await import("./reviewHelpers.ts");

test("formatReviewAnswerTag & deriveReviewTags: 공통코드 라벨 매핑 및 빈 값 제외", () => {
  assert.equal(formatReviewAnswerTag("size", "small"), "작았어요");
  assert.equal(formatReviewAnswerTag("size", "just_right"), "딱 맞았어요");
  assert.equal(formatReviewAnswerTag("size", "large"), "컸어요");
  assert.equal(formatReviewAnswerTag("appetite", "well"), "잘 먹었어요");
  assert.equal(formatReviewAnswerTag("comfort", "comfortable"), "편해했어요");
  assert.equal(formatReviewAnswerTag("after_eating", "upset"), "탈이 났어요");
  assert.equal(formatReviewAnswerTag("satisfaction", "good"), "마음에 들어요");
  assert.equal(formatReviewAnswerTag("custom", "value"), "custom: value");

  assert.deepEqual(deriveReviewTags(null), []);
  assert.deepEqual(
    deriveReviewTags({ size: "small", comfort: "", appetite: "some" }),
    ["작았어요", "조금 먹었어요"],
  );
});

test("hasReviewFitIssue: REVIEW_SIZE 불일치 코드만 이슈로 판별", () => {
  assert.equal(hasReviewFitIssue({ size: "small" }), true);
  assert.equal(hasReviewFitIssue({ size: "large" }), true);
  assert.equal(hasReviewFitIssue({ size: "just_right" }), false);
  assert.equal(hasReviewFitIssue({ appetite: "none" }), false);
  assert.equal(hasReviewFitIssue(null), false);
});

test("formatReviewSource & formatBreedLabel & formatPetProfile: 공식 코드 및 카테고리 분기", () => {
  assert.equal(formatReviewSource("form"), "직접 작성 후기");
  assert.equal(formatReviewSource("agent"), "AI 대화 후기");
  assert.equal(formatReviewSource("collected"), "외부 수집 후기");
  assert.equal(formatReviewSource("example"), "예시 데이터");
  assert.equal(formatReviewSource("partner"), "partner");

  assert.equal(formatBreedLabel("maltipoo"), "말티푸");
  assert.equal(formatBreedLabel("shih_tzu"), "시추");
  assert.equal(formatBreedLabel(null), null);

  assert.deepEqual(
    formatPetProfile({
      productCategory: "clothes",
      breed: "maltese",
      weightKg: 3.4,
      chestCm: 34,
      sizeLabel: "S",
    }),
    ["말티즈", "3.4kg", "가슴둘레 34cm", "구매 사이즈: S"],
  );

  // 사료·간식·영양제는 가슴둘레를 숨긴다
  assert.deepEqual(
    formatPetProfile({
      productCategory: "food",
      breed: "maltese",
      weightKg: 3.4,
      chestCm: 32,
      sizeLabel: null,
    }),
    ["말티즈", "3.4kg"],
  );
});
