import Link from "next/link";
import { useState } from "react";
import { BITES, GREETINGS, MINUTES, PACES, temperText } from "../text";
import type { Temper } from "../types";
import { Choices } from "./Choices";
import { buttonRow, ErrorText, Intro, mainButton, Side, subButton } from "./parts";

type Props = { isBusy: boolean; error: string | null; onSave: (temper: Temper) => void };

/** 산책 성향 입력. 모임을 열거나 신청하기 전에 한 번 나온다. 보호자가 직접 고르도록 미리 골라 두지 않는다. */
export function TemperScreen({ isBusy, error, onSave }: Props) {
  const [draft, setDraft] = useState<{ [Key in keyof Temper]: Temper[Key] | null }>({ greeting: null, bite: null, pace: null, minutes: null });
  const { greeting, bite, pace, minutes } = draft;
  const temper = greeting && bite && pace && minutes ? { greeting, bite, pace, minutes } : null;
  return (
    <>
      <Intro title={temper ? temperText(temper) : "저는 어떻게 산책하나요?"}>한 번만 알려 주면 다음 모임부터는 묻지 않아요.</Intro>
      <Side>
        <Choices label="다른 강아지를 만나면" options={GREETINGS} value={greeting} onChange={(value) => setDraft({ ...draft, greeting: value })} />
        <Choices label="사람이나 강아지를 문 적이" hint="있어도 모임장이 허용한 모임에는 갈 수 있어요" options={BITES} value={bite} onChange={(value) => setDraft({ ...draft, bite: value })} />
        <Choices label="산책 속도" options={PACES} value={pace} onChange={(value) => setDraft({ ...draft, pace: value })} />
        <Choices label="산책 시간" options={MINUTES} value={minutes} onChange={(value) => setDraft({ ...draft, minutes: value })} />
        <ErrorText>{error}</ErrorText>
        <div className={buttonRow}>
          <button type="button" disabled={!temper || isBusy} onClick={() => temper && onSave(temper)} className={mainButton}>저장하고 계속하기</button>
          <Link href="/walk" className={subButton}>닫기</Link>
        </div>
      </Side>
    </>
  );
}
