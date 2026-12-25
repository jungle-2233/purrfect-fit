"use client";

import { useMockSession } from "@/entities/session/useMockSession";

export function AskPetLabel() {
  const { activePet } = useMockSession();

  return <>{activePet ? `${activePet.name}에게 물어보기` : "내 반려동물에게 물어보기"}</>;
}
