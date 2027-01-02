"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ErrorText } from "@/components/Card";
import { openShop } from "../../api";
import { openHospital } from "../../consultsApi";
import { createPlace } from "../../placeApi";
import { Chip, InputField, plainButton, primaryButton } from "./fields";
import { useSave } from "./useSave";

const KINDS = {
  hospital: { label: "병원", nameLabel: "병원 이름", note: "면허를 확인한 뒤 보호자의 건강 상담에 답할 수 있어요." },
  grooming: { label: "미용실", nameLabel: "가게 이름", note: "먼저 비공개로 만들어져요. 나머지 정보를 채운 뒤 직접 공개하면 돼요." },
  hotel: { label: "호텔", nameLabel: "가게 이름", note: "먼저 비공개로 만들어져요. 나머지 정보를 채운 뒤 직접 공개하면 돼요." },
  shop: { label: "쇼핑몰", nameLabel: "쇼핑몰 이름", note: "등록하면 상품과 주문을 관리하는 화면이 열려요." },
};
type Kind = keyof typeof KINDS;

/** 아직 가게가 없는 판매자가 입점하는 첫 화면. 만들면 업종에 맞는 판매자센터가 열린다. */
export function PlaceRegisterCard({ onCreated }: { onCreated: () => void }) {
  const [kind, setKind] = useState<Kind>();
  const [name, setName] = useState("");
  const [vetName, setVetName] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const { isSaving, error, setError, save } = useSave();

  function pick(next: Kind) {
    setKind(next);
    setError(undefined);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!kind) return setError("업종을 골라 주세요.");
    if (!name.trim()) return setError(`${KINDS[kind].nameLabel}을 적어 주세요.`);
    if (kind === "hospital" && !vetName.trim()) return setError("수의사 이름을 적어 주세요.");
    if (kind === "hospital" && !licenseNumber.trim()) return setError("면허번호를 적어 주세요.");
    save(async () => {
      if (kind === "hospital") await openHospital({ name, vetName, licenseNumber });
      else if (kind === "shop") await openShop(name);
      else await createPlace(name.trim(), [kind]);
      onCreated();
    });
  }

  return (
    <form onSubmit={submit} className="grid w-full max-w-md gap-5 rounded-2xl border border-(--line) bg-white p-8">
      <div className="grid gap-1.5 text-center">
        <h1 className="text-xl font-extrabold text-foreground">가게를 등록해 볼까요?</h1>
        <p className="text-sm leading-6 text-(--sub)">{kind ? KINDS[kind].note : "어떤 가게인지 먼저 골라 주세요."}</p>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-xs text-(--sub)">업종 (하나만 고를 수 있어요)</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(KINDS) as Kind[]).map((key) => (
            <Chip key={key} isOn={kind === key} onClick={() => pick(key)}>{KINDS[key].label}</Chip>
          ))}
        </div>
      </fieldset>
      <InputField label={kind ? KINDS[kind].nameLabel : "가게 이름"} value={name} maxLength={50} onChange={(event) => setName(event.target.value)} />
      {kind === "hospital" && (
        <>
          <InputField label="수의사 이름 (답변에 함께 보여요)" value={vetName} maxLength={30} onChange={(event) => setVetName(event.target.value)} />
          <InputField label="면허번호 (보호자에게 보이지 않아요)" value={licenseNumber} maxLength={30} onChange={(event) => setLicenseNumber(event.target.value)} />
        </>
      )}
      <ErrorText id="place-register-error">{error}</ErrorText>
      <div className="grid gap-2">
        <button type="submit" disabled={isSaving} className={primaryButton}>
          {isSaving ? "만드는 중" : "가게 만들기"}
        </button>
        <Link href="/" className={plainButton}>메인으로 가기</Link>
      </div>
    </form>
  );
}
