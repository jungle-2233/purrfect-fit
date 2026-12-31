"use client";

import type { ReactNode } from "react";
import { PetFace } from "@/components/HeaderPet";
import type { DogProfile } from "@/entities/pet/types";
import { petFacts } from "../text";
import { cardStyle } from "./styles";

/** 오른쪽 칸 맨 위: 내 아이와 내 글 */
export function MyPetCard({ dog, title, note, children }: { dog: DogProfile; title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cardStyle}>
      <div className="flex items-center gap-3">
        <span className="scale-125 p-1"><PetFace photo={dog.photoUrl} /></span>
        <div className="min-w-0">
          <p className="truncate text-[17px] font-bold">{dog.name}</p>
          <p className="text-[14px] text-foreground-muted">{petFacts(dog)}</p>
        </div>
      </div>
      <div className="mt-4 mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">{title}</h2>
        {note && <span className="text-[13px] text-foreground-muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export function MyRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <li className="flex justify-between gap-3 border-t border-surface-border py-2.5 text-[14px]">
      <span className="min-w-0 truncate text-foreground-muted">{label}</span>
      <span className="shrink-0 font-bold">{value}</span>
    </li>
  );
}

export const Empty = ({ children }: { children: string }) => (
  <p className="border-t border-surface-border pt-3 text-[14px] text-foreground-muted">{children}</p>
);
