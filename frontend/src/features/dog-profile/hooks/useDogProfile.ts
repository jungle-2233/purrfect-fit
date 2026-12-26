"use client";

import { useEffect, useState } from "react";
import { FRONT_PHOTO_ID } from "@/components/pet-photos/PetPhotoSlot";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { useConfirm } from "@/components/useConfirm";
import { fetchDogProfile, isLoginRequired, isStorageFull, saveDogProfile } from "@/entities/pet/api";
import { eraseQuestion } from "@/entities/pet/changes";
import { focusField } from "../focusField";
import { emptyForm, hugeNumbers, toForm, toProfile, validate, validateStep } from "../profileForm";
import { toDateString } from "@/lib/date";
import { setImage } from "@/entities/pet/images";
import type { DogProfile, DogProfileInput } from "@/entities/pet/types";
import type { DogProfileForm, FormErrors, SetField } from "../types";

type Status =
  | "loading"
  | "loadFailed"
  | "loginRequired"
  | "ready"
  | "saving"
  | "saved"
  | "saveFailed"
  | "storageFull"
  | "loggedOut" // 저장하려는데 로그인이 끝나 있음
  | "alreadyRegistered"; // 이 화면을 연 뒤 다른 곳에서 먼저 등록함

export function useDogProfile() {
  const [status, setStatus] = useState<Status>("loading");
  const [saved, setSaved] = useState<DogProfile | null>(null);
  const [form, setForm] = useState<DogProfileForm>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const { confirm, dialog } = useConfirm();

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
      .catch((error: unknown) => {
        if (!ignore) setStatus(isLoginRequired(error) ? "loginRequired" : "loadFailed");
      });
    return () => {
      ignore = true;
    };
  }, []);

  const setField: SetField = (key, value) => {
    if (status === "saving") return; // 저장이 끝나면 서버가 준 값으로 칸을 다시 채운다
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

  /** 되살릴 수 없거나 잘못 적은 것 같은 값을 보호자에게 확인받는다. */
  async function confirmSave(next: DogProfileInput, latest: DogProfile | null): Promise<boolean> {
    const huge = hugeNumbers(next, saved);
    if (huge.length > 0 && !(await confirm(`${huge.join(", ")}가 맞나요?`, "네, 저장할게요"))) return false;
    const question = eraseQuestion(next, saved, latest);
    return question === null || confirm(question, "지우고 저장");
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
      const latest = await fetchDogProfile();
      if (!saved && latest) {
        setStatus("alreadyRegistered");
        return;
      }
      const next = toProfile(form, saved, today);
      if (!(await confirmSave(next, latest))) {
        setStatus("ready");
        return;
      }
      const profile = await saveDogProfile(next, saved, latest);
      setSaved(profile);
      setForm(toForm(profile, today));
      setStatus("saved");
    } catch (error) {
      setStatus(isLoginRequired(error) ? "loggedOut" : isStorageFull(error) ? "storageFull" : "saveFailed");
    }
  }

  return { status, isNew: saved === null, form, errors, setField, photos, checkStep, save, dialog };
}
