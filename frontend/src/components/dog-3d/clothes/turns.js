// 오래 걸리는 일을 나눠서 한다. 일은 yield로 쉬어도 되는 자리를 알려 주는 함수(generator)다.

/** 쉬지 않고 끝까지 한다 */
export function finish(job) {
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

/**
 * 화면에서 하는 일을 조금씩 나눠서 한다.
 * @param rest 밀린 장면을 그리게 잠깐 비켜 주는 함수
 * @param busy 쉬지 않고 이어서 하는 시간(ms)
 */
export async function inTurns(job, rest, busy = 5) {
  for (;;) {
    await rest();
    const since = performance.now();
    while (performance.now() - since < busy) {
      const step = job.next();
      if (step.done) return step.value;
    }
  }
}

/**
 * 맡은 일을 급한 것부터 한다. 하는 사이에 더 급한 일이 들어오면 그 일을 먼저 하고, 하던 일은 나중에 이어서 한다.
 * @param busy 쉬지 않고 이어서 하는 시간(ms). 넘으면 화면이나 새 부탁에 차례를 넘긴다
 */
export function createLine(busy) {
  let jobs = []; // { id, rank, run, done }
  let working = false;
  let isResting = false;
  let wake = () => {}; // 쉬는 동안 기다리는 곳

  function step(job) {
    let state;
    try {
      state = job.run.next();
      if (!state.done) return;
    } catch (error) {
      state = { error };
    }
    jobs = jobs.filter((other) => other !== job);
    job.done(state.value, state.error);
  }

  async function work() {
    while (jobs.length) {
      await new Promise((next) => (isResting ? (wake = next) : setTimeout(next)));
      const since = performance.now();
      while (jobs.length && performance.now() - since <= busy)
        step(jobs.reduce((first, job) => (job.rank < first.rank ? job : first)));
    }
    working = false;
  }

  return {
    /**
     * @param rank 작을수록 급하다. 같으면 먼저 맡은 일부터 한다
     * @param done (결과, 오류) 일을 마쳤을 때
     */
    add({ id, rank, run, done }) {
      jobs.push({ id, rank, run, done });
      if (working) return;
      working = true;
      work();
    },
    /** 맡긴 일이 얼마나 급한지 바꾼다 */
    hurry(id, rank) {
      for (const job of jobs) if (job.id === id) job.rank = rank;
    },
    /** 하던 일을 잠깐 쉬거나(true) 이어서 한다(false) */
    rest(on) {
      isResting = on;
      if (!on) wake();
    },
    /** 남겨 둘 일만 빼고 그만둔다. done은 부르지 않는다 */
    drop(stays = () => false) {
      jobs = jobs.filter(({ id }) => stays(id));
    },
  };
}
