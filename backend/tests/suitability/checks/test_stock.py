from uuid import uuid4

from app.products.schemas import Option
from app.recommendations.suitability.checks.stock import option_availability


def test_stock_is_scoped_to_linked_size(make_record, size):
    product = make_record("outdoor").detail
    option = Option(option_id=uuid4(), size_id=uuid4(), name="L", extra_price=0, stock=3)
    product.options.append(option)
    assert option_availability(product, size.size_id) == "unlinked"

    option.size_id = size.size_id
    option.stock = 0
    assert option_availability(product, size.size_id) == "sold_out"
    product.options.append(option.model_copy(update={"option_id": uuid4(), "stock": 1}))
    assert option_availability(product, size.size_id) == "available"
