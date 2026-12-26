import assert from "node:assert/strict";
import test from "node:test";

const {
  formatReviewAnswerTag,
  deriveReviewTags,
  hasReviewFitIssue,
  formatReviewSource,
  formatPetProfile,
} = await import("./reviewHelpers.ts");

test("formatReviewAnswerTag & deriveReviewTags: 답변 키/값 라벨 매핑 및 빈 값 제외", () => {
  assert.equal(formatReviewAnswerTag("size", "small"), "작아요");
  assert.equal(formatReviewAnswerTag("palatability", "high"), "기호성 높음");
  assert.equal(formatReviewAnswerTag("stretch", "good"), "신축성 좋음");
  assert.equal(formatReviewAnswerTag("digestion", "bad"), "소화 불편");
  assert.equal(formatReviewAnswerTag("custom", "value"), "custom: value");

  assert.deepEqual(deriveReviewTags(null), []);
  assert.deepEqual(
    deriveReviewTags({ size: "tight", stretch: "", palatability: "medium" }),
    ["타이트함", "기호성 보통"],
  );
});

test("hasReviewFitIssue: 치수 불일치 답변만 이슈로 판별", () => {
  for (const issue of ["small", "tight", "large", "loose"]) {
    assert.equal(hasReviewFitIssue({ size: issue }), true, issue);
  }
  assert.equal(hasReviewFitIssue({ size: "fit" }), false);
  assert.equal(hasReviewFitIssue({ palatability: "low" }), false);
  assert.equal(hasReviewFitIssue(null), false);
});

test("formatReviewSource & formatPetProfile: 출처 라벨 및 반려동물 프로필 누락 필드 생략", () => {
  assert.equal(formatReviewSource("internal"), "자사몰 구매 후기");
  assert.equal(formatReviewSource("platform"), "자사몰 구매 후기");
  assert.equal(formatReviewSource("external"), "외부 연동 후기");
  assert.equal(formatReviewSource("partner"), "partner");

  assert.deepEqual(
    formatPetProfile({
      breed: "말티즈",
      weightKg: 3.4,
      chestCm: 34,
      sizeLabel: "S",
    }),
    ["말티즈", "3.4kg", "가슴둘레 34cm", "구매 사이즈: S"],
  );

  assert.deepEqual(
    formatPetProfile({
      breed: null,
      weightKg: null,
      chestCm: 38,
      sizeLabel: null,
    }),
    ["가슴둘레 38cm"],
  );
});
