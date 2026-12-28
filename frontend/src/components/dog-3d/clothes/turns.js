// 오래 걸리는 일을 나눠서 한다. 일은 yield로 쉬어도 되는 자리를 알려 주는 함수(generator)다.

const BUSY = 8; // 쉬지 않고 이어서 하는 시간(ms). 넘으면 화면을 먼저 그린다

/** 쉬지 않고 끝까지 한다 */
export function finish(job) {
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

/**
 * 화면을 그려 가며 한다. 하는 동안에도 강아지가 계속 움직인다.
 * @param alive 계속해도 되는지. 아니면 그만두고 null을 돌려준다
 */
export async function inTurns(job, alive) {
  let since = performance.now(),
    step = job.next();
  while (!step.done) {
    if (performance.now() - since > BUSY) {
      await new Promise((next) => setTimeout(next));
      if (!alive()) return null;
      since = performance.now();
    }
    step = job.next();
  }
  return step.value;
}
