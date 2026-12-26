import { apiRequest } from "@/lib/apiClient";
import type { SignupPayload } from "./types";

export interface AuthUserDto {
  userId: string;
  email: string;
  displayName: string;
  marketingOptIn: boolean;
}

export function fetchCurrentUser(): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>("/api/auth/me", { method: "GET" });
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
