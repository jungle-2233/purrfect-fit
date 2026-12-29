import type { ProductSummary } from "@/entities/product/api";
import type { products } from "./catalog";

export type Product = (typeof products)[number];
export type HomeRecommendationFeed = {
  petId: string;
  recommended: (ProductSummary & {
    reasons: string[];
    size: {
      recommendedSizeId: string | null;
      recommendedSizeLabel: string | null;
    };
  })[];
  blockedByReason: string | null;
  needsProfileMeasurements: boolean;
};
export type Search = { q?: string | string[]; category?: string | string[] };

export type { MemberDog } from "@/entities/pet/memberDog";

export type PetReview = {
  breed: string;
  weightKg: number;
  ageYears: number;
  option: string;
  rating: number;
  result: "good" | "ok" | "bad";
  text: string;
  date: string;
};
