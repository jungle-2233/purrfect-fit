import { EXAMPLE_DRAWS } from "./exampleDogs";
import { LETTER_MAX } from "./text";
import type { PenpalState } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 개개팅 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
let state: PenpalState = { isOn: false, drawn: null, redrawsLeft: 3, replyLimitMinutes: 7 * 24 * 60 };
let turn = 0;

const answer = async (next: PenpalState = state): Promise<PenpalState> => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  state = next;
  return next;
};

export const fetchPenpal = () => answer();

/** 만 19세 이상임을 확인한 보호자의 참여를 켜고 첫 상대를 뽑는다. */
export const joinPenpal = () => answer({ ...state, isOn: true, drawn: EXAMPLE_DRAWS[turn] });

export function redrawPenpal(): Promise<PenpalState> {
  if (state.redrawsLeft === 0) return Promise.reject(new Error("다시 뽑기를 모두 썼어요."));
  turn += 1;
  return answer({ ...state, drawn: EXAMPLE_DRAWS[turn] ?? null, redrawsLeft: state.redrawsLeft - 1 });
}

/** 지금 뽑힌 상대에게 첫 편지를 보낸다. */
export async function sendFirstLetter(petId: string, body: string): Promise<void> {
  await answer();
  if (state.drawn?.dog.petId !== petId || !body.trim() || body.length > LETTER_MAX) throw new Error("편지를 보내지 못했어요.");
}
