"""쇼핑을 설치하지 않은 구성에서도 기존 대화를 이어 쓸 때 필요한 저장 형식 호환."""


def without_shopping_permissions(previous: dict[str, object]) -> dict[str, object]:
    metadata = dict(previous)
    metadata.pop("pending_override", None)
    stock = previous.get("stock")
    if not isinstance(stock, dict):
        return metadata

    # 다른 버전에서 남긴 필드는 보존한다. pending 생략은 구형 'view' 질문을 복원한다.
    return {**metadata, "stock": {
        **stock, "pending": None, "proposed": None, "correction": None,
        "approved": None, "approval_id": None,
    }}
