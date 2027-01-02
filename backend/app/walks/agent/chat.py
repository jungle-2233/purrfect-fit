"""산책 준비 대화에 모임 번호를 남기고, 질문할 때마다 참가 자격을 다시 확인한다."""

from dataclasses import replace
from uuid import UUID

from fastapi import HTTPException

from app.pet_agent.runtime.conversation import Chat
from app.walks.context import WalkContext, read_walk_context


def attach_walk(chat: Chat, walk_id: UUID | None) -> Chat:
    """새 대화에 모임을 연결한다. 번호만 저장하고 모임 정보는 매번 새로 읽는다."""
    if walk_id is None:
        return chat
    return replace(chat, metadata={**chat.metadata, "walk_id": str(walk_id)})


async def restore_walk(chat: Chat, user_id: UUID, pet_id: UUID) -> WalkContext | None:
    """모임에서 시작하지 않은 대화면 None.

    참가가 취소됐거나 모임이 끝나도 None이라 일반 대화로 이어 간다.
    첫 질문부터 그러면 대화를 시작하지 않는다.
    """
    if not (walk_id := chat.metadata.get("walk_id")):
        return None
    walk = await read_walk_context(user_id, pet_id, UUID(walk_id))
    if walk is None and not chat.conversation.messages:
        raise HTTPException(404, "참가 중인 산책 모임을 찾을 수 없어요.")
    return walk
