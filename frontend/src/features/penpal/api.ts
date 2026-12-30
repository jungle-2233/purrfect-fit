import { EXAMPLE_DRAWS, exampleThreads } from "./exampleDogs";
import { LETTER_MAX, SLOT_MAX, takesSlot } from "./text";
import type { LetterDraft, PenpalLetter, PenpalState, PenpalThread } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 개개팅 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
const REDRAWS = 3;
let state: PenpalState = { isOn: false, drawn: null, redrawsLeft: REDRAWS, replyLimitMinutes: 7 * 24 * 60, threads: [] };
let letters: Record<string, PenpalLetter[]> = {};
let turn = 0;

const wait = () => new Promise((resolve) => setTimeout(resolve, 300));

async function answer(change: Partial<PenpalState> = {}): Promise<PenpalState> {
  await wait();
  state = { ...state, ...change };
  return state;
}

/** 아직 편지를 주고받지 않은 예시 상대를 차례로 고른다. */
function draw(threads: PenpalThread[]): PenpalState["drawn"] {
  const left = EXAMPLE_DRAWS.filter(({ dog }) => threads.every((thread) => thread.dog.petId !== dog.petId));
  return left[turn % left.length] ?? null;
}

/** 편지를 넣고, 그 펜팔을 편지함 맨 위로 올린다. */
function addLetter(thread: PenpalThread, { letterId, body }: LetterDraft): PenpalLetter {
  const letter = { letterId, body, isMine: true, createdAt: new Date().toISOString() };
  const { penpalId } = thread;
  letters = { ...letters, [penpalId]: [...(letters[penpalId] ?? []), letter] };
  const moved = { ...thread, lastLetter: { isMine: true, isRead: false, createdAt: letter.createdAt } };
  state = { ...state, threads: [moved, ...state.threads.filter((other) => other.penpalId !== penpalId)] };
  return letter;
}

const isWritten = (body: string) => body.trim() !== "" && body.length <= LETTER_MAX;
const hasSlot = () => state.threads.filter(takesSlot).length < SLOT_MAX;

export const fetchPenpal = () => answer();

/** 만 19세 이상임을 확인한 보호자의 참여를 켜고 상대를 뽑는다. */
export const joinPenpal = () => answer({ isOn: true, drawn: draw(state.threads) });

/** 참여를 끈다. 새 연결만 멈추고 하던 펜팔은 남는다. */
export const leavePenpal = () => answer({ isOn: false, drawn: null });

export function redrawPenpal(): Promise<PenpalState> {
  if (state.redrawsLeft === 0) return Promise.reject(new Error("다시 뽑기를 모두 썼어요."));
  turn += 1;
  return answer({ drawn: draw(state.threads), redrawsLeft: state.redrawsLeft - 1 });
}

/** 지금 뽑힌 상대에게 첫 편지를 보내고 다음 상대를 뽑는다. 예시에서는 이때 다른 보호자의 편지도 도착한다. */
export async function sendFirstLetter(petId: string, draft: LetterDraft, myName: string): Promise<PenpalState> {
  await wait();
  const dog = state.drawn?.dog;
  if (dog?.petId !== petId || !isWritten(draft.body) || !hasSlot()) throw new Error("편지를 보내지 못했어요.");
  if (state.threads.length === 0) {
    const examples = exampleThreads(myName);
    state = { ...state, threads: examples.map(({ thread }) => thread) };
    letters = Object.fromEntries(examples.map((example) => [example.thread.penpalId, example.letters]));
  }
  const now = new Date();
  addLetter({
    penpalId: crypto.randomUUID(), status: "waiting", isFirstMine: true, dog,
    replyDueAt: new Date(now.getTime() + state.replyLimitMinutes * 60_000).toISOString(),
    lastLetter: { isMine: true, isRead: false, createdAt: now.toISOString() },
  }, draft);
  state = { ...state, drawn: draw(state.threads), redrawsLeft: REDRAWS };
  return state;
}

/** 주고받은 편지를 오래된 것부터 가져온다. 받은 편지는 읽은 것이 된다. */
export async function fetchLetters(penpalId: string): Promise<PenpalLetter[]> {
  await wait();
  state = {
    ...state,
    threads: state.threads.map((thread) =>
      thread.penpalId === penpalId ? { ...thread, lastLetter: { ...thread.lastLetter, isRead: true } } : thread),
  };
  return letters[penpalId] ?? [];
}

/** 답장을 보낸다. 받은 첫 편지에 답장하면 펜팔이 된다. */
export async function sendReply(penpalId: string, draft: LetterDraft): Promise<PenpalLetter> {
  await wait();
  const thread = state.threads.find((other) => other.penpalId === penpalId);
  const canReply = thread && (thread.status === "active" || (!thread.isFirstMine && hasSlot()));
  if (!canReply || !isWritten(draft.body)) throw new Error("답장을 보내지 못했어요.");
  return addLetter({ ...thread, status: "active" }, draft);
}
