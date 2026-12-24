"use client";

import { useEffect, useState } from "react";
import { fetchDogProfile, saveDogProfile } from "@/entities/pet/api";
import { checkPhoto, readPhoto } from "../photo";
import { focusField } from "../focusField";
import { emptyForm, toForm, toProfile, validate, validateStep } from "../profileForm";
import { toDateString } from "@/lib/date";
import type { DogProfile } from "@/entities/pet/types";
import type { DogProfileForm, FormErrors, SetField } from "../types";

type Status = "loading" | "loadFailed" | "ready" | "saving" | "saved" | "saveFailed";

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

  async function pickPhoto(file: File) {
    const problem = checkPhoto(file);
    if (problem) {
      setErrors((current) => ({ ...current, photoUrl: problem }));
      return;
    }
    try {
      setField("photoUrl", await readPhoto(file));
    } catch {
      setErrors((current) => ({ ...current, photoUrl: "사진을 읽지 못했어요. 다시 골라 주세요." }));
    }
  }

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
    setStatus("saving");
    try {
      const profile = toProfile(form, saved, today);
      await saveDogProfile(profile);
      setSaved(profile);
      setStatus("saved");
    } catch {
      setStatus("saveFailed");
    }
  }

  return { status, isNew: saved === null, form, errors, setField, pickPhoto, checkStep, save };
}
