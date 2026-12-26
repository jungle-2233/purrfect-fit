"""기존 상품의 태그를 전환하고 검색 별칭을 보존한다. uv run python -m app.products.convert_tags"""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.product_tags import PRODUCT_TAGS
from app.codes.seed import sync_codes
from app.core.db import engine
from app.products.models import Product
from app.products.tags import SEARCH_ALIASES, validate_tags
from app.seller.models import SellerProductConfig

ALL_IN_ONE = UUID("e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce")
LEGACY = {name: code for code, name in PRODUCT_TAGS.items()}
LEGACY.update({"산책용": "walking", "숨쉬는메쉬": "breathable_mesh", "훈련간식": "training_treat"})
OMIT = {"가을겨울", "신축성보통", "가슴둘레중요", "기관지보호", "피부피모", "저알러지"}


def convert_tags(db: Session) -> int:
    """알 수 없는 값은 임의로 지우지 않는다. 실패 시 호출자가 전체를 롤백한다."""
    sync_codes(db)
    count = 0
    for product in db.scalars(select(Product).with_for_update()):
        tags = product.tags
        if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            raise ValueError(f"{product.id}: 태그 배열을 확인해주세요.")
        codes = list(dict.fromkeys(LEGACY.get(tag, tag) for tag in tags if tag not in OMIT))
        if product.id == ALL_IN_ONE and "다리 끼움" in tags and "all_in_one" not in codes:
            codes.append("all_in_one")
        validate_tags(codes)
        aliases = [name for name in SEARCH_ALIASES if name in tags]
        if aliases:
            config = db.scalar(
                select(SellerProductConfig).where(SellerProductConfig.product_id == product.id)
            )
            if config is None:
                raise ValueError(f"{product.id}: 검색 별칭을 저장할 판매자 설정이 없습니다.")
            config.search_keywords = list(dict.fromkeys([*config.search_keywords, *aliases]))
        if codes != tags:
            product.tags = codes
            count += 1
    db.flush()
    return count


if __name__ == "__main__":
    with Session(engine) as session, session.begin():
        count = convert_tags(session)
    print(f"상품 {count}개의 태그를 전환했습니다.")
