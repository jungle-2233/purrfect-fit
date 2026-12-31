"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { destination, examples, fresh, updateBooking, type Changes, type Kind, type Venues } from "../scenarios";

const key = "reservation-preview-v1";

function parseChanges(raw: string | null): Changes {
  if (!raw) return fresh;
  try {
    const data = JSON.parse(raw);
    const ids = (value: unknown) => Array.isArray(value) && value.every(id => typeof id === "string");
    return ids(data?.read) && ids(data?.canceled) ? data : fresh;
  } catch {
    return fresh;
  }
}

function hasReview(name: string, kind: Kind) {
  try {
    const entry = JSON.parse(localStorage.getItem(name) || "null");
    return entry?.kind === kind && typeof entry.body === "string" && entry.rating >= 1 && entry.rating <= 5;
  } catch { return false; }
}

export function usePreview(venues: Venues) {
  const params = useSearchParams();
  const history = params.get("view") === "history";
  const filter = params.get("kind");
  const kind = filter === "grooming" || filter === "hotel" ? filter : "all";
  const scene = params.get("state");
  const id = params.get("booking");
  const [changes, setChanges] = useState<Changes>(fresh);
  const [warning, setWarning] = useState(false);
  const [reviews, setReviews] = useState({ grooming: false, hotel: false });

  useEffect(() => {
    function refresh() {
      try {
        setChanges(parseChanges(localStorage.getItem(key)));
        setWarning(false);
      } catch { setWarning(true); }
      setReviews({ grooming: hasReview(venues.grooming.key, "grooming"), hotel: hasReview(venues.hotel.key, "hotel") });
    }
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [venues]);

  function save(next: Changes) {
    setChanges(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setWarning(false); }
    catch { setWarning(true); }
  }

  const rows = examples.filter(row => kind === "all" || row.kind === kind)
    .map(row => updateBooking(row, changes));
  const notices = rows.filter(row => row.ago);
  const unread = notices.filter(row => !changes.read.includes(row.id));
  const visible = history ? rows.sort((a,b) => {
    const upcoming = (stage: string) => ["pending","confirmed"].includes(stage);
    return Number(upcoming(b.stage))-Number(upcoming(a.stage)) ||
      (upcoming(a.stage) ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start));
  }) : notices;
  const selected = visible.find(row => row.id === id);
  const current = selected ?? visible[0];

  return {
    history, kind, scene, warning, selected, current, visible, unread,
    reviewed: reviews[current.kind],
    back: destination(history, kind),
    open: (rowId: string) => {
      if (window.matchMedia("(max-width: 1023px)").matches) window.scrollTo(0, 0);
      if (!history && !changes.read.includes(rowId)) save({...changes, read: [...changes.read, rowId]});
    },
    readAll: () => save({...changes, read: [...changes.read, ...unread.map(row => row.id)]}),
    cancel: () => save({...changes, canceled: [...changes.canceled, current.id]}),
    reset: () => save(fresh),
  };
}
