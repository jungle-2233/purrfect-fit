import type { PetGender, PetNeuterStatus } from "@/entities/pet/types";

export const genderOptions: { value: PetGender; label: string }[] = [
  { value: "female", label: "여아" },
  { value: "male", label: "남아" },
  { value: "unknown", label: "모름" },
];

export const neuterStatusOptions: { value: PetNeuterStatus; label: string }[] = [
  { value: "neutered", label: "했어요" },
  { value: "intact", label: "안 했어요" },
  { value: "unknown", label: "모름" },
];
