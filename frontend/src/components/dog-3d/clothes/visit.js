// 옷을 안 입을 수도 있는 친구 강아지의 일꾼. 옷을 만들 때만 불렀다가, 다 만들면 보내 메모리를 돌려준다.
// 여러 마리가 있는 화면에서 강아지마다 일꾼을 두면 한 명이 0.1~0.2GB씩 쓴다(room.js).

/**
 * tailor.js의 일꾼과 똑같이 쓴다.
 * @param open (onAnswer) => 일꾼 { send, close }. 못 부르면 null
 * @param receive 일꾼이 보낸 것을 받는 함수
 * @param onFail 일꾼을 못 불렀을 때
 */
export function callOnDemand(open, receive, onFail) {
  let worker = null;
  const asked = new Set(); // 아직 답을 못 받은 부탁의 번호
  let dog = null, fit = null; // 일꾼이 올 때마다 다시 알려 줄 강아지와 치수. 털은 dog에 담긴 것이 늘 지금 것이다

  function close() {
    worker?.close();
    worker = null;
    asked.clear();
  }
  function finish(ids) {
    for (const id of ids) asked.delete(id);
    if (!asked.size) close();
  }
  function answer(made) {
    if (!made.isMore) finish([made.id]);
    receive(made);
  }
  function make(order) {
    if (!worker) {
      worker = open(answer);
      if (!worker) return onFail();
      for (const one of [dog, fit]) if (one) worker.send(one);
    }
    asked.add(order.id);
    worker.send(order);
  }
  return {
    isApart: true,
    send(order) {
      if (order.type === "dog") dog = order;
      else if (order.type === "make") make(order);
      else if (order.type === "fit") {
        fit = order;
        close(); // 하던 일은 이제 쓸 데가 없다
      } else {
        worker?.send(order);
        if (order.type === "drop") finish(order.ids);
      }
    },
    close,
  };
}
