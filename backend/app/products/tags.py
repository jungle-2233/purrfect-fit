from app.codes.product_tags import PRODUCT_TAGS

# 기존 판매자 상품의 검색 키워드 중 이 별칭만 검색한다.
SEARCH_ALIASES = ("가을겨울", "산책용", "숨쉬는메쉬", "훈련간식")


def validate_tags(tags: list[str]) -> list[str]:
    codes = set(tags)
    if unknown := codes.difference(PRODUCT_TAGS):
        raise ValueError(f"미등록 PRODUCT_TAG: {sorted(unknown)}")
    if len(tags) != len(codes):
        raise ValueError("중복된 상품 태그입니다.")
    if {"thickness_thin", "thickness_thick"} <= codes:
        raise ValueError("두께는 하나만 선택할 수 있습니다.")
    if "no_leg_insertion" in codes and codes & {"leg_insertion", "all_in_one"}:
        raise ValueError("다리 끼움 없음과 다리 끼움 또는 올인원을 함께 선택할 수 없습니다.")
    return tags
