"use client";

import { useDogProfile } from "@/entities/pet/useDogProfile";

export function AskPetLabel() {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;

  return <>{dog ? `${dog.name}에게 물어보기` : "내 반려동물에게 물어보기"}</>;
}
