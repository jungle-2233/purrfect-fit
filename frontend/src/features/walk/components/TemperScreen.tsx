import Link from "next/link";
import { useState } from "react";
import { BITES, GREETINGS, MINUTES, PACES, temperText } from "../text";
import type { Temper } from "../types";
import { Choices } from "./Choices";
import { buttonRow, ErrorText, Intro, mainButton, Side, subButton } from "./parts";

type Props = { saved: Temper | null; isBusy: boolean; error: string | null; onSave: (temper: Temper) => void };

/** 산책 성향 입력. 모임을 열거나 신청하기 전에 한 번 나오고, 저장한 뒤에는 고칠 수 있다. 처음에는 보호자가 직접 고르도록 미리 골라 두지 않는다. */
export function TemperScreen({ saved, isBusy, error, onSave }: Props) {
  const [draft, setDraft] = useState<{ [Key in keyof Temper]: Temper[Key] | null }>(saved ?? { walkGreeting: null, walkBite: null, walkPace: null, walkMinutes: null });
  const { walkGreeting, walkBite, walkPace, walkMinutes } = draft;
  const temper = walkGreeting && walkBite && walkPace && walkMinutes ? { walkGreeting, walkBite, walkPace, walkMinutes } : null;
  return (
    <>
      <Intro title={temper ? temperText(temper) : "저는 어떻게 산책하나요?"}>{saved ? "이미 확정된 참가는 그대로예요. 바뀐 성향은 함께 걷는 참가자에게도 보여요." : "한 번만 알려 주면 다음 모임부터는 묻지 않아요."}</Intro>
      <Side>
        <Choices label="다른 강아지를 만나면" options={GREETINGS} value={walkGreeting} onChange={(value) => setDraft({ ...draft, walkGreeting: value })} />
        <Choices label="사람이나 강아지를 문 적이" hint="있어도 모임장이 허용한 모임에는 갈 수 있어요" options={BITES} value={walkBite} onChange={(value) => setDraft({ ...draft, walkBite: value })} />
        <Choices label="산책 속도" options={PACES} value={walkPace} onChange={(value) => setDraft({ ...draft, walkPace: value })} />
        <Choices label="산책 시간" options={MINUTES} value={walkMinutes} onChange={(value) => setDraft({ ...draft, walkMinutes: value })} />
        <ErrorText>{error}</ErrorText>
        <div className={buttonRow}>
          <button type="button" disabled={!temper || isBusy} onClick={() => temper && onSave(temper)} className={mainButton}>{saved ? "저장하기" : "저장하고 계속하기"}</button>
          <Link href="/walk" className={subButton}>닫기</Link>
        </div>
      </Side>
    </>
  );
}
