export interface MockPetProfile {
  petId: string;
  name: string;
  breed: string;
  ageYears: number;
  weightKg: number;
  chestCm: number | null;
  backLengthCm: number | null;
  confirmedAllergens: string[];
  preferences: string[];
  missingMeasurements: string[];
}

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
