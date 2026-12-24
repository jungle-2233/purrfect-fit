import type { MockPetProfile } from "@/entities/pet/types";
import type { AuthState, LoginResult } from "./types";

const STORAGE_KEY = "purrfect-fit-mock-auth-v1";

export const DEMO_ACCOUNT = {
  email: "demo@purrfect.test",
  password: "password123",
  userId: "user-demo-1",
  displayName: "콩이 보호자",
} as const;

export const INITIAL_DEMO_PETS: MockPetProfile[] = [
  {
    petId: "pet-kong",
    name: "콩이",
    breed: "말티즈",
    ageYears: 7,
    weightKg: 4.2,
    chestCm: 38,
    backLengthCm: 27,
    confirmedAllergens: ["닭"],
    preferences: ["부드러운 식감"],
    missingMeasurements: ["배 길이"],
  },
  {
    petId: "pet-bori",
    name: "보리",
    breed: "푸들",
    ageYears: 3,
    weightKg: 5.4,
    chestCm: 42,
    backLengthCm: null,
    confirmedAllergens: [],
    preferences: [],
    missingMeasurements: ["등 길이", "배 길이"],
  },
];

const DEFAULT_STATE: AuthState = {
  session: {
    userId: DEMO_ACCOUNT.userId,
    email: DEMO_ACCOUNT.email,
    displayName: DEMO_ACCOUNT.displayName,
    activePetId: INITIAL_DEMO_PETS[0].petId,
  },
  pets: INITIAL_DEMO_PETS,
};

let memoryState: AuthState = DEFAULT_STATE;
let hydratedFromStorage = false;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function persistState(next: AuthState) {
  memoryState = next;
  if (typeof window !== "undefined") {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  emitChange();
}

function ensureHydrated() {
  if (hydratedFromStorage || typeof window === "undefined") {
    return;
  }

  hydratedFromStorage = true;
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return;
  }

  try {
    const parsed = JSON.parse(raw) as AuthState;
    if (parsed && Array.isArray(parsed.pets)) {
      memoryState = parsed;
    }
  } catch {
    window.sessionStorage.removeItem(STORAGE_KEY);
  }
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): AuthState {
  ensureHydrated();
  return memoryState;
}

export function getAuthServerSnapshot(): AuthState {
  return DEFAULT_STATE;
}

export function loginWithDemoAccount(email: string, password: string): LoginResult {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    return { ok: false, error: "이메일 형식을 확인해 주세요." };
  }

  if (password.length < 4) {
    return { ok: false, error: "비밀번호를 4자 이상 입력해 주세요." };
  }

  if (normalizedEmail !== DEMO_ACCOUNT.email || password !== DEMO_ACCOUNT.password) {
    return {
      ok: false,
      error: "일치하는 테스트 계정이 없습니다. (예시: demo@purrfect.test / password123)",
    };
  }

  persistState({
    ...memoryState,
    session: {
      userId: DEMO_ACCOUNT.userId,
      email: DEMO_ACCOUNT.email,
      displayName: DEMO_ACCOUNT.displayName,
      activePetId: memoryState.pets[0]?.petId ?? null,
    },
  });

  return { ok: true };
}

export function logoutMockSession() {
  persistState({
    ...memoryState,
    session: null,
  });
}

export function selectActivePet(petId: string | null) {
  if (!memoryState.session) {
    return;
  }

  persistState({
    ...memoryState,
    session: { ...memoryState.session, activePetId: petId },
  });
}

export function updatePetProfile(
  petId: string,
  updater: (pet: MockPetProfile) => MockPetProfile,
) {
  persistState({
    ...memoryState,
    pets: memoryState.pets.map((pet) => (pet.petId === petId ? updater(pet) : pet)),
  });
}

export function restorePetSnapshot(snapshot: MockPetProfile) {
  persistState({
    ...memoryState,
    pets: memoryState.pets.map((pet) => (pet.petId === snapshot.petId ? snapshot : pet)),
  });
}
