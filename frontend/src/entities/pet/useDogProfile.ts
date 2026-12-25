"use client";

import { useEffect, useState } from "react";
import { DOG_PROFILE_CHANGE, fetchDogProfile } from "./api";
import type { DogProfile } from "./types";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; dog: DogProfile | null };

export function useDogProfile(): State {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let ignore = false;
    function load() {
      fetchDogProfile()
        .then((dog) => {
          if (!ignore) setState({ status: "ready", dog });
        })
        .catch(() => {
          if (!ignore) setState({ status: "failed" });
        });
    }
    load();
    window.addEventListener(DOG_PROFILE_CHANGE, load);
    return () => {
      ignore = true;
      window.removeEventListener(DOG_PROFILE_CHANGE, load);
    };
  }, []);

  return state;
}
