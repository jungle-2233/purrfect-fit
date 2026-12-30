"use client";

import { ClosedDays } from "./ClosedDays";
import { HoursForm } from "./HoursForm";
import { PlacePage } from "./PlacePage";

export function PlaceHoursPage() {
  return (
    <PlacePage title="영업시간 · 휴무" activeHref="/seller/hours">
      {(place, setPlace) => (
        <div className="grid max-w-3xl gap-4">
          <HoursForm place={place} setPlace={setPlace} />
          <ClosedDays place={place} />
        </div>
      )}
    </PlacePage>
  );
}
