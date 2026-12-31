"use client";

import { useEffect, useState } from "react";
import { fetchFavorites, setFavorite, type FavoritePlace } from "./favorites";

export function usePlaceFavorites() {
  const [places, setPlaces] = useState<FavoritePlace[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchFavorites(signal).then((items) => {
      if (!signal.aborted) setPlaces(items);
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setFailed(false);
    setAttempt(value => value + 1);
  }

  async function toggle(place: FavoritePlace) {
    if (!places || saving) return;
    const liked = places.some(item => item.placeId === place.placeId);
    setSaving(true);
    setError("");
    try {
      await setFavorite(place.placeId, !liked);
      setPlaces(liked ? places.filter(item => item.placeId !== place.placeId) : [place, ...places]);
    } catch {
      setError("찜 상태를 변경하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return { places, saving, failed, retry, error, toggle };
}
