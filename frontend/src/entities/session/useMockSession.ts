"use client";

import { useSyncExternalStore } from "react";
import {
  getAuthServerSnapshot,
  getAuthSnapshot,
  loginWithEmail,
  loginWithSocial,
  logoutMockSession,
  restorePetSnapshot,
  selectActivePet,
  subscribeAuth,
  updatePetProfile,
} from "./sessionStore";

export function useMockSession() {
  const auth = useSyncExternalStore(
    subscribeAuth,
    getAuthSnapshot,
    getAuthServerSnapshot,
  );

  const activePet = auth.session
    ? auth.pets.find((pet) => pet.petId === auth.session?.activePetId) ?? null
    : null;

  return {
    session: auth.session,
    pets: auth.pets,
    activePet,
    login: loginWithEmail,
    loginWithSocial,
    logout: logoutMockSession,
    selectActivePet,
    updatePetProfile,
    restorePetSnapshot,
  };
}
