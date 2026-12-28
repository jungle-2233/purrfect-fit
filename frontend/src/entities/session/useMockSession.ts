"use client";

import { useSyncExternalStore } from "react";
import {
  cancelCartMerge,
  dismissCartMerge,
  retryCartMerge,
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
    session: auth.session,
    restoring: auth.restoring,
    cartMerge: auth.cartMerge,
    retryCartMerge,
    cancelCartMerge,
    dismissCartMerge,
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
