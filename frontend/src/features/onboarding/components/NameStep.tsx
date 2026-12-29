import { useState, type FormEvent } from "react";
import { BREEDS } from "@/entities/pet/breeds";
import { UNKNOWN_BREED } from "../onboardingModel";

interface NameStepProps {
  name: string;
  breed: string;
  onChangeName: (value: string) => void;
  onChangeBreed: (value: string) => void;
  onSubmit: () => void;
}

export function NameStep({ name, breed, onChangeName, onChangeBreed, onSubmit }: NameStepProps) {
  const [isAsked, setIsAsked] = useState(false);
  const nameError = isAsked && !name.trim() ? "이름을 입력해 주세요." : null;
  const breedError = isAsked && !breed ? "품종을 골라 주세요. 잘 몰라도 괜찮아요." : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAsked(true);
    onSubmit();
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="text-center">
      <div className="text-[26px] font-black leading-[1.42] tracking-[-0.04em] text-foreground sm:text-[34px]">
        우리 아이 이름은
        <br />
        <input
          type="text"
          value={name}
          maxLength={16}
          required
          autoFocus
          autoComplete="off"
          placeholder="콩이"
          aria-label="우리 아이 이름"
          aria-invalid={nameError !== null}
          aria-describedby="name-step-error"
          onChange={(event) => onChangeName(event.target.value)}
          className="mx-1 inline-block w-[130px] border-b-[2.5px] border-foreground bg-transparent px-1 pb-0.5 text-center text-brand placeholder:font-bold placeholder:text-[#d5c9c1] focus:border-[#c47d54] focus:outline-none sm:w-[172px]"
        />
        이에요.
      </div>

      <div className="mx-auto mt-6 flex max-w-[280px] items-center gap-3">
        <label htmlFor="onboarding-breed" className="shrink-0 text-[14.5px] font-bold text-foreground-muted">
          품종
        </label>
        <select
          id="onboarding-breed"
          value={breed}
          required
          aria-invalid={breedError !== null}
          aria-describedby="name-step-error"
          onChange={(event) => onChangeBreed(event.target.value)}
          className={`h-[46px] w-full min-w-0 cursor-pointer rounded-[12px] border-[1.5px] bg-white px-3 text-[15px] font-bold focus:border-brand focus:outline-none ${
            breedError ? "border-danger" : "border-surface-border"
          } ${breed ? "text-foreground" : "text-foreground-muted"}`}
        >
          <option value="" disabled>골라 주세요</option>
          {BREEDS.map(({ code, name: label }) => (
            <option key={code} value={code}>{label}</option>
          ))}
          <option value={UNKNOWN_BREED}>잘 모르겠어요</option>
        </select>
      </div>

      <div id="name-step-error" role="alert" className="mt-3 text-[13px] font-semibold text-danger">
        {nameError && <p>{nameError}</p>}
        {breedError && <p>{breedError}</p>}
      </div>

      <button
        type="submit"
        className="mt-5 h-[46px] cursor-pointer rounded-full bg-brand px-6 text-[14px] font-bold text-white transition hover:bg-brand-hover"
      >
        다음
      </button>
    </form>
  );
}
