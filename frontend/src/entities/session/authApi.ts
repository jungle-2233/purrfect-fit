import { apiRequest } from "@/lib/apiClient";
import type { AccountType, MemberInfoChange, SignupPayload } from "./types";

export interface AuthUserDto {
  userId: string;
  email: string;
  displayName: string;
  accountType: AccountType;
  marketingOptIn: boolean;
}

export function fetchCurrentUser(): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>("/api/auth/me", { method: "GET" });
}

export function updateMemberInfoApi(change: MemberInfoChange): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>("/api/users/me", { method: "PATCH", body: change });
}

/** 바꾸면 이 기기만 로그인이 유지되고 다른 기기는 로그아웃된다. */
export function changePasswordApi(currentPassword: string, newPassword: string): Promise<void> {
  return apiRequest<void>("/api/users/me/password", {
    method: "POST",
    body: { currentPassword, newPassword },
  });
}

export function loginWithEmailApi(
  email: string,
  password: string,
  rememberMe: boolean,
): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>("/api/auth/login", {
    method: "POST",
    body: { email, password, rememberMe },
    skipRefresh: true,
  });
}

export function signupWithEmailApi(payload: SignupPayload): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>("/api/auth/signup", {
    method: "POST",
    body: {
      displayName: payload.name.trim(),
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      agreedTerms: payload.agreedTerms,
      agreedPrivacy: payload.agreedPrivacy,
      marketingOptIn: payload.marketingOptIn,
      accountType: payload.accountType,
      rememberMe: Boolean(payload.rememberMe),
    },
    skipRefresh: true,
  });
}

export function logoutApi(): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>("/api/auth/logout", {
    method: "POST",
    skipRefresh: true,
  });
}
