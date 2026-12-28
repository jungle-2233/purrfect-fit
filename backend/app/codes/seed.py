"""공통코드 목록. 코드를 추가하려면 CODES에 한 줄을 더하고 아래 명령을 실행한다.

uv run python -m app.codes.seed
"""

from collections import Counter

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.codes.product_tags import PRODUCT_TAGS
from app.core.db import engine

# (group_code, code, name). 화면에는 같은 분류 안에서 적힌 순서대로 보인다.
# code는 다른 표에 저장되므로 한 번 정하면 바꾸지 않는다. name과 순서는 바꿔도 된다.
CODES = [
    *(("PRODUCT_TAG", code, name) for code, name in PRODUCT_TAGS.items()),
    ("CATEGORY", "food", "사료"),
    ("CATEGORY", "snack", "간식"),
    ("CATEGORY", "health", "영양제·건강"),
    ("CATEGORY", "clothes", "의류·패션"),
    ("CATEGORY", "outdoor", "산책·외출"),
    ("CATEGORY", "hygiene", "위생·배변·목욕"),
    ("CATEGORY", "living", "리빙·식기"),
    ("CATEGORY", "toy", "장난감·훈련"),
    ("INGREDIENT", "chicken", "닭"),
    ("INGREDIENT", "beef", "소"),
    ("INGREDIENT", "salmon", "연어"),
    ("INGREDIENT", "duck", "오리"),
    ("INGREDIENT", "milk", "우유"),
    ("INGREDIENT", "sweet_potato", "고구마"),
    ("INGREDIENT", "wheat", "밀"),
    ("INGREDIENT", "turkey", "칠면조"),
    ("INGREDIENT", "pork", "돼지"),
    ("INGREDIENT", "lamb", "양"),
    ("INGREDIENT", "tuna", "참치"),
    ("INGREDIENT", "egg", "계란"),
    ("INGREDIENT", "corn", "옥수수"),
    ("INGREDIENT", "rice", "쌀"),
    ("INGREDIENT", "soy", "대두"),
    ("INGREDIENT", "potato", "감자"),
    ("INGREDIENT", "pea", "완두콩"),
    ("INGREDIENT", "carrot", "당근"),
    ("INGREDIENT", "pumpkin", "단호박"),
    ("INGREDIENT", "tapioca", "타피오카"),
    ("INGREDIENT", "rosemary", "로즈마리"),
    ("INGREDIENT", "vegetable_glycerin", "식물성 글리세린"),
    ("INGREDIENT", "barley", "보리"),
    ("INGREDIENT", "millet", "기장"),
    ("INGREDIENT", "banana", "바나나"),
    ("INGREDIENT", "apple", "사과"),
    ("INGREDIENT", "blueberry", "블루베리"),
    ("INGREDIENT", "cabbage", "양배추"),
    ("INGREDIENT", "broccoli", "브로콜리"),
    ("INGREDIENT", "spinach", "시금치"),
    ("INGREDIENT", "lotus_root", "연근"),
    ("INGREDIENT", "ginseng", "인삼"),
    ("INGREDIENT", "flaxseed", "아마씨"),
    ("INGREDIENT", "pollock", "명태"),
    ("INGREDIENT", "green_mussel", "초록입홍합"),
    ("INGREDIENT", "venison", "사슴"),
    ("INGREDIENT", "mealworm", "밀웜"),
    ("INGREDIENT", "yeast", "효모"),
    ("INGREDIENT", "additive", "첨가물·영양 성분"),
    # 후기 속성 이름. reviews.answers의 키와 reviews.aspects의 aspect에 쓴다.
    # 값은 "REVIEW_" + 이름 대문자 분류에서 찾는다. 예: size -> REVIEW_SIZE
    ("REVIEW_ASPECT", "size", "사이즈"),
    ("REVIEW_ASPECT", "comfort", "착용감"),
    ("REVIEW_ASPECT", "appetite", "먹은 정도"),
    ("REVIEW_ASPECT", "after_eating", "먹은 뒤"),
    ("REVIEW_ASPECT", "kibble_size", "알갱이 크기"),
    ("REVIEW_ASPECT", "satisfaction", "만족도"),
    ("REVIEW_ASPECT", "shrink", "세탁 후 줄어듦"),
    ("REVIEW_ASPECT", "static", "정전기"),
    ("REVIEW_ASPECT", "put_on", "입히기"),
    # 목록에 없는 속성. 값은 공통코드가 아니라 AI가 쓴 글이고 숫자 세기에 쓰지 않는다
    ("REVIEW_ASPECT", "other", "기타"),
    # 후기에서 보호자가 고르는 답. reviews.answers에 코드로 저장한다
    ("REVIEW_SIZE", "small", "작았어요"),
    # 사이즈 판정의 fit, 사진 방향의 right와 헷갈리지 않게 just_right로 쓴다
    ("REVIEW_SIZE", "just_right", "딱 맞았어요"),
    ("REVIEW_SIZE", "large", "컸어요"),
    ("REVIEW_COMFORT", "comfortable", "편해했어요"),
    ("REVIEW_COMFORT", "awkward", "조금 어색해했어요"),
    ("REVIEW_COMFORT", "disliked", "싫어했어요"),
    ("REVIEW_APPETITE", "well", "잘 먹었어요"),
    ("REVIEW_APPETITE", "some", "조금 먹었어요"),
    ("REVIEW_APPETITE", "none", "안 먹었어요"),
    ("REVIEW_AFTER_EATING", "fine", "괜찮았어요"),
    ("REVIEW_AFTER_EATING", "upset", "탈이 났어요"),
    ("REVIEW_AFTER_EATING", "unsure", "잘 모르겠어요"),
    # 사료와 간식에만 묻는다. 영양제에는 묻지 않는다
    ("REVIEW_KIBBLE_SIZE", "small", "작았어요"),
    ("REVIEW_KIBBLE_SIZE", "just_right", "적당했어요"),
    ("REVIEW_KIBBLE_SIZE", "large", "컸어요"),
    ("REVIEW_SATISFACTION", "good", "마음에 들어요"),
    ("REVIEW_SATISFACTION", "ok", "보통이에요"),
    ("REVIEW_SATISFACTION", "bad", "아쉬워요"),
    # 보호자에게 묻지 않고 AI가 후기 글에서만 뽑는 속성
    ("REVIEW_SHRINK", "yes", "세탁 후 줄었어요"),
    ("REVIEW_SHRINK", "no", "세탁해도 줄지 않았어요"),
    ("REVIEW_STATIC", "yes", "정전기가 나요"),
    ("REVIEW_STATIC", "no", "정전기가 없어요"),
    ("REVIEW_PUT_ON", "easy", "입히기 쉬워요"),
    ("REVIEW_PUT_ON", "hard", "입히기 어려워요"),
    # 견종. pets.breed와 reviews.breed에 코드로 저장한다. 앞의 7개는 3D 강아지가 있는 견종이다
    ("BREED", "maltipoo", "말티푸"),
    ("BREED", "maltese", "말티즈"),
    ("BREED", "pomeranian", "포메라니안"),
    ("BREED", "shih_tzu", "시추"),
    ("BREED", "chihuahua", "치와와"),
    ("BREED", "pug", "퍼그"),
    ("BREED", "shiba", "시바견"),
    ("BREED", "poodle", "푸들"),
    ("BREED", "bichon", "비숑"),
    ("BREED", "yorkshire_terrier", "요크셔테리어"),
    ("BREED", "dachshund", "닥스훈트"),
    ("BREED", "welsh_corgi", "웰시코기"),
    ("BREED", "french_bulldog", "프렌치불독"),
    ("BREED", "golden_retriever", "골든 리트리버"),
    ("BREED", "jindo", "진돗개"),
    ("BREED", "mix", "믹스"),
    ("BREED", "etc", "기타"),  # 목록에 없는 견종. 견종을 모르면 null로 둔다
]


def sync_codes(db: Session) -> None:
    """CODES를 common_codes에 넣는다. 이미 있으면 이름과 순서만 고친다.

    목록에서 뺀 코드는 DB에서 지우지 않는다. 그 코드를 쓰는 상품이 남아 있을 수 있다.
    """
    # 순서는 분류마다 1부터 매긴다. 한 분류에 코드를 더해도 다른 분류의 번호는 그대로다
    counts: Counter[str] = Counter()
    rows = []
    for group_code, code, name in CODES:
        counts[group_code] += 1
        rows.append(
            {"group_code": group_code, "code": code, "name": name, "sort_order": counts[group_code]}
        )
    statement = insert(CommonCode).values(rows)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=["group_code", "code"],
            set_={"name": statement.excluded.name, "sort_order": statement.excluded.sort_order},
        )
    )


if __name__ == "__main__":
    with Session(engine) as session:
        sync_codes(session)
        session.commit()
    print(f"공통코드 {len(CODES)}개를 반영했습니다.")
