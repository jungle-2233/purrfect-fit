from typing import Literal
from uuid import UUID

from pydantic import Field

from app.core.schemas import ApiModel

AccountType = Literal["buyer", "seller"]


class SignupRequest(ApiModel):
    display_name: str = Field(min_length=1, max_length=60)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    agreed_terms: bool
    agreed_privacy: bool
    marketing_opt_in: bool = False
    remember_me: bool = False
    account_type: AccountType = "buyer"


class LoginRequest(ApiModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class AuthUserResponse(ApiModel):
    user_id: UUID
    email: str
    display_name: str
    account_type: AccountType = "buyer"
    marketing_opt_in: bool = False


class MessageResponse(ApiModel):
    detail: str
