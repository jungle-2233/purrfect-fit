"use client";

import { useEffect, useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { fetchHomeRecommendations } from "../api";
import type { HomeRecommendationFeed } from "../types";

type FeedState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; feed: HomeRecommendationFeed };

export function useHomeRecommendations(dog: DogProfile) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ dog: DogProfile; attempt: number; state: FeedState }>();

  useEffect(() => {
    const request = new AbortController();
    fetchHomeRecommendations(dog.petId, request.signal)
      .then((feed): FeedState => feed.petId === dog.petId
        ? { status: "ready", feed }
        : { status: "failed" })
      .catch((): FeedState => ({ status: "failed" }))
      .then((state) => {
        if (!request.signal.aborted) setLoaded({ dog, attempt, state });
      });
    return () => request.abort();
  }, [dog, attempt]);

  const state: FeedState = loaded?.dog === dog && loaded.attempt === attempt
    ? loaded.state
    : { status: "loading" };
  return { state, retry: () => setAttempt((previous) => previous + 1) };
}
