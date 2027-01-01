"use client";

import { useEffect, useState } from "react";
import { FRONT_PHOTO_ID } from "@/components/pet-photos/PetPhotoSlot";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { useConfirm } from "@/components/useConfirm";
import { fetchConfirmed, fetchDogProfile, isLoginRequired, PhotoSaveError, saveDogProfile } from "@/entities/pet/api";
import { eraseQuestion } from "@/entities/pet/changes";
import { startCustomDog } from "@/entities/pet/customDog";
import { focusField } from "../focusField";
import { emptyForm, toForm, toProfile, validate, validateStep } from "../profileForm";
import { toDateString } from "@/lib/date";
import { imagesOf, setImage } from "@/entities/pet/images";
import { hugeNumbers } from "@/entities/pet/numberFields";
import { syncPetModel } from "@/entities/pet/petModel";
import type { DogProfile } from "@/entities/pet/types";
import type { DogProfileForm, FormErrors, SetField } from "../types";

type Status =
  | "loading"
  | "loadFailed"
  | "loginRequired"
  | "ready"
  | "saving"
  | "saved"
  | "saveFailed"
  | "photoFailed" // 프로필은 저장했는데 사진 일부를 저장하지 못함
  | "loggedOut" // 저장하려는데 로그인이 끝나 있음
  | "alreadyRegistered"; // 이 화면을 연 뒤 다른 곳에서 먼저 등록함

export function useDogProfile() {
  const [status, setStatus] = useState<Status>("loading");
  const [saved, setSaved] = useState<DogProfile | null>(null);
  const [form, setForm] = useState<DogProfileForm>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [photoError, setPhotoError] = useState(""); // 다음 저장이 성공할 때까지 남긴다. 칸을 고쳐 status가 바뀌어도 지우지 않는다.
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

  const photosLockedUntil = saved?.photosLockedUntil ?? null;
  const photos = usePetPhotos(
    form.images,
    status === "saving" || photosLockedUntil !== null,
    (angle, imageUrl) => {
      setForm((current) => ({ ...current, images: setImage(current.images, angle, imageUrl) }));
      setStatus("ready");
    },
    Number(form.weightKg) || null,
    saved === null,
  );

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
    const hasErrors = showErrors(validate(form, today, saved === null));
    const hasFront = photos.checkFront();
    if (hasErrors || !hasFront) {
      if (!hasErrors) focusField(FRONT_PHOTO_ID);
      setStatus("ready");
      return;
    }
    setStatus("saving");
    try {
      const next = toProfile(form, saved, today);
      const huge = hugeNumbers(next, saved);
      const isSizeRight = huge.length === 0 || (await confirm(`${huge.join(", ")}가 맞나요?`, "네, 저장할게요"));
      const confirmed = isSizeRight
        ? await fetchConfirmed((latest) => eraseQuestion(next, saved, latest), (question) => confirm(question, "지우고 저장"))
        : null;
      if (!confirmed) {
        setStatus("ready");
        return;
      }
      if (!saved && confirmed.latest) {
        setStatus("alreadyRegistered");
        return;
      }
      const profile = await saveDogProfile(next, saved, confirmed.latest);
      setSaved(profile);
      setForm(toForm(profile, today));
      setPhotoError("");
      setStatus("saved");
      void syncPetModel(profile.petId, imagesOf(profile));
      void startCustomDog(profile);
    } catch (error) {
      if (error instanceof PhotoSaveError) {
        // 이미 등록됐으니 다음 저장은 새로 등록하지 않고 고친다. 실패한 사진은 칸에 남긴다.
        const { profile, images, message } = error;
        setSaved(profile);
        setForm({ ...toForm(profile, today), images });
        setPhotoError(message);
        setStatus("photoFailed");
        return;
      }
      setStatus(isLoginRequired(error) ? "loggedOut" : "saveFailed");
    }
  }

  const isChanged = saved !== null && JSON.stringify(form) !== JSON.stringify(toForm(saved, toDateString(new Date())));

  return { status, photoError, isNew: saved === null, isChanged, form, errors, setField, photos, photosLockedUntil, checkStep, save, dialog };
}
