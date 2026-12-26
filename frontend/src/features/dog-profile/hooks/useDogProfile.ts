"use client";

import { useEffect, useState } from "react";
import { FRONT_PHOTO_ID } from "@/components/pet-photos/PetPhotoSlot";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { fetchDogProfile, isStorageFull, saveDogProfile } from "@/entities/pet/api";
import { focusField } from "../focusField";
import { emptyForm, toForm, toProfile, validate, validateStep } from "../profileForm";
import { toDateString } from "@/lib/date";
import { imagesOf, setImage } from "@/entities/pet/images";
import { syncPetModel } from "@/entities/pet/petModel";
import type { DogProfile } from "@/entities/pet/types";
import type { DogProfileForm, FormErrors, SetField } from "../types";

type Status = "loading" | "loadFailed" | "ready" | "saving" | "saved" | "saveFailed" | "storageFull";

export function useDogProfile() {
  const [status, setStatus] = useState<Status>("loading");
  const [saved, setSaved] = useState<DogProfile | null>(null);
  const [form, setForm] = useState<DogProfileForm>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    let ignore = false;
    fetchDogProfile()
      .then((profile) => {
        if (ignore) return;
        if (profile) {
          setSaved(profile);
          setForm(toForm(profile, toDateString(new Date())));
        }
        setStatus("ready");
      })
      .catch(() => {
        if (!ignore) setStatus("loadFailed");
      });
    return () => {
      ignore = true;
    };
  }, []);

  const setField: SetField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setStatus("ready");
  };

  const photos = usePetPhotos(form.images, status === "saving", (angle, imageUrl) => {
    setForm((current) => ({ ...current, images: setImage(current.images, angle, imageUrl) }));
    setStatus("ready");
  });

  function showErrors(found: FormErrors): boolean {
    setErrors(found);
    const firstError = Object.keys(found)[0];
    if (firstError) focusField(firstError);
    return firstError !== undefined;
  }

  function checkStep(step: number): boolean {
    return !showErrors(validateStep(form, step, toDateString(new Date())));
  }

  async function save() {
    const today = toDateString(new Date());
    if (showErrors(validate(form, today))) {
      setStatus("ready");
      return;
    }
    if (!photos.checkFront()) {
      focusField(FRONT_PHOTO_ID);
      setStatus("ready");
      return;
    }
    setStatus("saving");
    try {
      const profile = toProfile(form, saved, today);
      await saveDogProfile(profile);
      setSaved(profile);
      setStatus("saved");
      void syncPetModel(imagesOf(profile));
    } catch (error) {
      setStatus(isStorageFull(error) ? "storageFull" : "saveFailed");
    }
  }

  return { status, isNew: saved === null, form, errors, setField, photos, checkStep, save };
}
