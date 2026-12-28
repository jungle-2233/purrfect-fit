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
  signupWithEmail,
  subscribeAuth,
  updateMemberInfo,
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
    checkingSession: auth.checkingSession,
    session: auth.session,
    pets: auth.pets,
    activePet,
    login: loginWithEmail,
    signup: signupWithEmail,
    loginWithSocial,
    logout: logoutMockSession,
    updateMemberInfo,
    selectActivePet,
    updatePetProfile,
    restorePetSnapshot,
  };
}
