"use client";

import { useEffect, useState } from "react";
import { fetchDogProfile } from "@/entities/pet/api";
import type { DogProfile } from "@/entities/pet/types";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; dog: DogProfile | null };

export function useDogProfile(): State {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let ignore = false;
    fetchDogProfile()
      .then((dog) => {
        if (!ignore) setState({ status: "ready", dog });
      })
      .catch(() => {
        if (!ignore) setState({ status: "failed" });
      });
    return () => {
      ignore = true;
    };
  }, []);

  return state;
}
