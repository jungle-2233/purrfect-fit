import type { MockPetProfile } from "@/entities/pet/types";

export type AuthProvider = "email" | "kakao" | "naver" | "google";

export type SocialAuthProvider = Exclude<AuthProvider, "email">;

export const AUTH_PROVIDER_LABELS: Record<AuthProvider, string> = {
  email: "이메일",
  kakao: "카카오",
  naver: "네이버",
  google: "Google",
};

export interface MockUserSession {
  userId: string;
  email: string;
  displayName: string;
  provider?: AuthProvider;
  activePetId: string | null;
}

export interface AuthState {
  session: MockUserSession | null;
  pets: MockPetProfile[];
}

export interface LoginResult {
  ok: boolean;
  error?: string;
}
