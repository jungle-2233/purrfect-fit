"use client";

import { useEffect, useState } from "react";
import { fetchDogProfile, isLoginRequired, saveDogProfile } from "@/entities/pet/api";
import type { DogProfile } from "@/entities/pet/types";
import { numberError } from "@/lib/numberError";
import { labelOf, PARTS } from "../fit";
import type { Measures, PartKey } from "../types";

type Inputs = Record<PartKey, string>;

const emptyInputs: Inputs = { neckCm: "", chestCm: "", backCm: "" };

/** 판정에 쓰는 강아지 치수를 불러오고, 빠진 치수를 받아 프로필에 저장한다. */
export function useDogMeasures() {
  const [status, setStatus] = useState<"loading" | "loadFailed" | "ready" | "saving">("loading");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [profile, setProfile] = useState<DogProfile | null>(null);
  const [formMode, setFormMode] = useState<"missing" | "all" | "closed">("missing");
  const [inputs, setInputs] = useState<Inputs>(emptyInputs);
  const [errors, setErrors] = useState<Partial<Inputs>>({});
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchDogProfile()
      .then((loaded) => {
        if (ignore) return;
        setProfile(loaded);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (ignore) return;
        // 로그인 전이어도 옷 치수는 보여 준다.
        setNeedsLogin(isLoginRequired(error));
        setStatus(isLoginRequired(error) ? "ready" : "loadFailed");
      });
    return () => {
      ignore = true;
    };
  }, []);

  const formParts =
    !profile || formMode === "closed"
      ? []
      : PARTS.filter(({ key }) => formMode === "all" || profile[key] === null);

  function openForm(mode: "missing" | "all") {
    setInputs(
      mode === "all" && profile
        ? {
            neckCm: profile.neckCm?.toString() ?? "",
            chestCm: profile.chestCm?.toString() ?? "",
            backCm: profile.backCm?.toString() ?? "",
          }
        : emptyInputs,
    );
    setErrors({});
    setMessage(null);
    setFormMode(mode);
  }

  function closeForm() {
    setErrors({});
    setMessage(null);
    setFormMode("closed");
  }

  function setInput(key: PartKey, value: string) {
    setInputs((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  /** 저장했으면 true */
  async function save(): Promise<boolean> {
    if (!profile) return false;
    const found: Partial<Inputs> = {};
    for (const { key, fullLabel } of formParts) {
      const error = numberError(inputs[key], `${fullLabel}는`);
      if (error) found[key] = error;
    }
    const filled = formParts.filter(({ key }) => inputs[key].trim());
    if (filled.length === 0) found[formParts[0].key] = "치수를 하나 이상 입력해 주세요.";
    setErrors(found);
    const firstError = formParts.find(({ key }) => found[key]);
    if (firstError) {
      document.getElementById(firstError.key)?.focus();
      return false;
    }

    const measures: Partial<Measures> = {};
    for (const { key } of formParts) {
      measures[key] = inputs[key].trim() ? Number(inputs[key]) : null;
    }
    setStatus("saving");
    try {
      // 다른 탭에서 고친 프로필을 덮어쓰지 않게 저장하기 직전에 다시 읽는다.
      const latest = (await fetchDogProfile()) ?? profile;
      const next = await saveDogProfile({ ...latest, ...measures }, latest);
      setProfile(next);
      setInputs(emptyInputs);
      setFormMode("missing");
      const only = filled.length === 1 ? filled[0].key : null;
      setMessage({
        text: only ? `${labelOf(only)} ${next[only]}cm를 저장했어요` : "치수를 저장했어요",
        isError: false,
      });
      return true;
    } catch (error) {
      const text = isLoginRequired(error) ? "로그인이 끝났어요. 다시 로그인한 뒤 저장해 주세요." : "저장하지 못했어요. 다시 눌러 주세요.";
      setMessage({ text, isError: true });
      return false;
    } finally {
      setStatus("ready");
    }
  }

  return { status, needsLogin, profile, formMode, formParts, inputs, errors, message, openForm, closeForm, setInput, save };
}
