import { ApiError } from "@/lib/apiClient";
import { addMeasurement, fetchChanges, saveChanges, voidChange, type Measurement, type PetChange, type PetChanges, type Talk } from "./changesApi";
import { rowsOf } from "./changeText";

export type ChangesState = {
  status: "loading" | "failed" | "ready";
  rows: (PetChange & { previousValue?: number })[];
  remeasure: PetChanges["remeasure"];
  /** 저장하지 않기로 체크를 푼 항목 */
  unpicked: string[];
  /** 저장하지 못한 항목과 이유. 이 값들도 이번 대화의 판정에는 계속 쓰인다. */
  failures: Record<string, string>;
  isBusy: boolean;
  error: string | null;
  needsLogin: boolean;
};

const START: ChangesState = {
  status: "loading", rows: [], remeasure: [], unpicked: [], failures: {}, isBusy: false, error: null, needsLogin: false,
};
const NO_ANSWER = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";

export const pickedOf = ({ rows, unpicked }: ChangesState) =>
  rows.filter(({ changeId, isSaved }) => !isSaved && !unpicked.includes(changeId));

/** 대화 하나의 변화 목록. onProfileSaved는 프로필에 저장된 것이 하나라도 있으면 부른다. */
export function createChangesStore(talk: Talk, onProfileSaved: () => void) {
  let state = START;
  let version = 0; // 늦게 온 조회 결과가 방금 고친 목록을 덮어쓰지 않게 한다
  const listeners = new Set<() => void>();

  function patch(next: Partial<ChangesState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  function show({ changes, remeasure }: PetChanges) {
    version++;
    // before는 동시 수정 검사용 프로필 값이다. 화면에서 방금 바뀐 값은 따로 기억한다.
    const rows = rowsOf(changes, talk.sessionId).map(row => {
      if (row.value === null || row.isSaved) return row;
      const prior = state.rows.find(item => item.kind === row.kind);
      if (!prior || prior.value === null) return row;
      const previousValue = prior.changeId === row.changeId ? prior.previousValue : prior.value;
      return previousValue == null ? row : { ...row, previousValue };
    });
    patch({ status: "ready", rows, remeasure });
  }

  function explain(error: unknown) {
    const needsLogin = error instanceof ApiError && error.status === 401;
    return { needsLogin, error: needsLogin ? null : error instanceof ApiError ? error.message : NO_ANSWER };
  }

  /** 하나씩만 실행한다. 성공했으면 true다. */
  async function run(work: () => Promise<void>): Promise<boolean> {
    if (state.isBusy) return false;
    patch({ isBusy: true, error: null, needsLogin: false });
    try {
      await work();
      return true;
    } catch (error) {
      patch(explain(error));
      return false;
    } finally {
      patch({ isBusy: false });
    }
  }

  async function load() {
    const request = ++version;
    try {
      const found = await fetchChanges(talk);
      if (request === version) show(found);
    } catch (error) {
      // 이미 보여 준 목록이 있으면 지우지 않는다
      if (request === version) patch({ status: state.status === "ready" ? "ready" : "failed", ...explain(error) });
    }
  }

  const save = () => run(async () => {
    const picked = pickedOf(state);
    if (!picked.length) return;
    let results;
    try {
      results = await saveChanges(talk, picked);
    } catch (error) {
      // 저장된 뒤에 응답만 끊겼을 수 있어 실제 목록으로 확인한다
      const found = await fetchChanges(talk).catch(() => null);
      if (!found) throw error;
      show(found);
      const saved = new Set(found.changes.filter(({ isSaved }) => isSaved).map(({ changeId }) => changeId));
      if (picked.some(({ changeId }) => saved.has(changeId))) onProfileSaved();
      if (picked.every(({ changeId }) => saved.has(changeId))) return patch({ failures: {} });
      throw error;
    }
    const saved = new Set(results.filter(({ status }) => status === "saved").map(({ changeId }) => changeId));
    patch({
      rows: state.rows.map((row) => (saved.has(row.changeId) ? { ...row, isSaved: true } : row)),
      failures: Object.fromEntries(
        results.filter(({ status }) => status === "failed").map(({ changeId, message }) => [changeId, message ?? "저장하지 못했어요."]),
      ),
    });
    if (saved.size) onProfileSaved();
    // 실패한 항목의 "지금 프로필 값"이 바뀌었을 수 있다. 못 읽어도 저장 결과는 그대로 보여 준다
    await fetchChanges(talk).then(show, () => undefined);
  });

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    save,
    toggle(changeId: string) {
      const { unpicked } = state;
      patch({ unpicked: unpicked.includes(changeId) ? unpicked.filter((id) => id !== changeId) : [...unpicked, changeId] });
    },
    /** 이번 대화의 판정에 바로 쓴다. 프로필에는 저장하지 않는다. */
    measure: (measurement: Measurement) => run(async () => show(await addMeasurement(talk, measurement))),
    undo: (changeId: string, releaseAllergy: boolean) =>
      run(async () => show(await voidChange(talk, changeId, releaseAllergy))),
  };
}
