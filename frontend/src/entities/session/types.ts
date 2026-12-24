import type { MockPetProfile } from "@/entities/pet/types";

export interface MockUserSession {
  userId: string;
  email: string;
  displayName: string;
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
