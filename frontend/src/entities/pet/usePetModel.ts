"use client";

import { useEffect, useState } from "react";
import { fetchDogProfile } from "./api";
import { imagesOf } from "./images";
import { fetchPetModel, PET_MODEL_CHANGE, retryPetModel, syncPetModel, type PetModel } from "./petModel";
import type { PetImage } from "./types";

type State = { status: "loading" } | { status: "ready"; model: PetModel | null };

async function savedImages(): Promise<PetImage[]> {
  const dog = await fetchDogProfile();
  return dog ? imagesOf(dog) : [];
}

/** 저장된 3D 정보. 만드는 중에 새로고침했으면 저장된 사진으로 다시 시작한다. */
export function usePetModel() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let ignore = false;
    async function load() {
      const model = await fetchPetModel();
      if (!ignore) setState({ status: "ready", model });
      return model;
    }
    async function start() {
      const model = await load();
      if (model?.status === "processing") await syncPetModel(await savedImages());
    }
    start().catch((error: unknown) => console.error("3D 정보를 불러오지 못했어요.", error));
    window.addEventListener(PET_MODEL_CHANGE, load);
    return () => {
      ignore = true;
      window.removeEventListener(PET_MODEL_CHANGE, load);
    };
  }, []);

  return {
    isLoading: state.status === "loading",
    model: state.status === "ready" ? state.model : null,
    retry: async () => retryPetModel(await savedImages()),
  };
}
