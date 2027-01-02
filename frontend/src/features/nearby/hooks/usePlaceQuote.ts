import { useEffect, useRef, useState } from "react";
import { fetchDogProfiles } from "@/entities/pet/api";
import type { DogProfile } from "@/entities/pet/types";
import { ApiError } from "@/lib/apiClient";
import { fetchPlaceQuote, fetchQuotePlace } from "../quoteApi";
import type { Quote, QuotePlace, QuoteRequest } from "../quote";

type PetList = { status: "ready"; pets: DogProfile[] } | { status: "login" | "error" };
type LoadState = { status: "loading" | "missing" | "error" } |
  { status: "ready"; place: QuotePlace; petList: PetList };

export function useQuoteInputs(placeId: string) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const place = await fetchQuotePlace(placeId, controller.signal);
      let petList: PetList = { status: "ready", pets: [] };
      if ((place.trialAvailable || (place.isDemo && !place.categories.includes("hospital"))) && place.services?.length) {
        try {
          const pets = await fetchDogProfiles(controller.signal);
          petList = { status: "ready", pets };
        } catch (error) {
          petList = { status: error instanceof ApiError && error.status === 401 ? "login" : "error" };
        }
      }
      if (!controller.signal.aborted) setState({ status: "ready", place, petList });
    }
    load().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setState({ status: error instanceof ApiError && [404, 422].includes(error.status) ? "missing" : "error" });
    });
    return () => controller.abort();
  }, [placeId]);

  return state;
}

export function usePlaceQuote(placeId: string) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    request.current = null;
    setPending(false);
    setQuote(null);
    setError("");
  }

  async function submit(body: QuoteRequest) {
    reset();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const result = await fetchPlaceQuote(placeId, body, controller.signal);
      if (!controller.signal.aborted) setQuote(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof ApiError ? error.message : "견적을 불러오지 못했어요. 다시 시도해 주세요.");
      }
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return { quote, pending, error, reset, submit };
}
