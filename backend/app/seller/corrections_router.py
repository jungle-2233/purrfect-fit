from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.seller import fit_corrections
from app.seller.product_schemas import CorrectionDecision, FitCorrectionList
from app.seller.reviews_router import StoreDep

corrections_router = APIRouter(prefix="/corrections", dependencies=[Depends(ensure_allowed_origin)])


@corrections_router.get("")
def list_corrections(db: DbSession, store: StoreDep) -> FitCorrectionList:
    """확인을 기다리는 치수 보정 제안과 최근에 처리한 제안"""
    fit_corrections.suggest(db, store.id)
    return fit_corrections.list_corrections(db, store.id)


@corrections_router.put("/{correction_id}", status_code=204)
def decide(correction_id: UUID, data: CorrectionDecision, db: DbSession, store: StoreDep) -> None:
    """제안대로 바꾸거나, 고쳐서 바꾸거나, 그대로 둔다."""
    fit_corrections.decide(db, store.id, correction_id, data.row)
