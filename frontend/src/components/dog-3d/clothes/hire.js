// 옷을 만드는 일꾼(workroom.worker.js)을 부른다.
// 다른 화면에서 미리 만든 옷(early.js)을 다시 쓰려면 같은 코드로 만든 옷이어야 해서, 부르는 곳이 달라도 모두 여기서 부른다.
let waiting = []; // 미리 불러 둔 일꾼들

const open = () => new Worker(new URL("./workroom.worker.js", import.meta.url), { type: "module" });

/** 일꾼이 오는 데 0.1초 넘게 걸려서, 강아지 파일을 받는 동안 count명을 미리 불러 둔다 */
export function callAhead(count) {
  try {
    while (waiting.length < count) {
      const worker = open();
      worker.onerror = () => (waiting = waiting.filter((other) => other !== worker));
      waiting.push(worker);
    }
  } catch {
    // 일꾼을 못 쓰는 브라우저. tailor.js가 화면 쪽에서 만든다
  }
}

/** 일꾼을 못 쓰는 브라우저에서는 오류를 낸다 */
export const hireWorker = () => waiting.shift() ?? open();
