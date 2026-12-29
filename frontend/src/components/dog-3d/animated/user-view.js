// 사용자가 드래그로 돌리고 휠로 확대·축소하는 것을 받아, 지금 배율과 움직인 빠르기를 알려 준다.
// 여기 값은 사용자가 직접 조작할 때만 바뀐다. 창 크기나 강아지 체형이 바뀌어도 그대로다.

const MAX_ZOOM = 1.6; // 가장 클 때. 가장 작을 때는 1(받침이 다 보이는 원래 크기)
const WHEEL_SPEED = 0.0015; // 휠 한 칸(100)에 약 1.16배
const PINCH_SPEED = 0.01; // 터치패드를 벌리고 오므릴 때(ctrl이 눌린 휠로 들어온다)
const EASE = 10; // 원하는 배율까지 따라가는 빠르기
const LINE_PX = 33; // 휠 값을 줄 단위로 주는 브라우저에서 한 줄을 몇 px로 볼지

export function createUserView(element, controls, onChange) {
  let zoom = 1;
  let wanted = 1;
  let angle = null;

  function onWheel(event) {
    event.preventDefault(); // 강아지 위에서는 페이지를 스크롤하지 않는다
    const px = event.deltaMode === 1 ? event.deltaY * LINE_PX : event.deltaY;
    const speed = event.ctrlKey ? PINCH_SPEED : WHEEL_SPEED;
    wanted = Math.min(MAX_ZOOM, Math.max(1, wanted * Math.exp(-px * speed)));
    onChange();
  }
  element.addEventListener("wheel", onWheel, { passive: false });

  return {
    get zoom() { return zoom; },
    /** 처음 배율로 돌린다. 돌려받은 함수를 부르면 보던 배율로 돌아간다. */
    restart() {
      const seen = wanted;
      const set = (scale) => {
        zoom = wanted = scale;
        angle = null; // 카메라가 옮겨진 것을 돌린 것으로 세지 않게
      };
      set(1);
      return () => set(seen);
    },
    /** 한 장면만큼 나아간다. turn = 강아지가 도는 빠르기(도/초), grow = 커지는 빠르기(초당 배율의 로그) */
    step(seconds, instant) {
      const before = zoom;
      zoom += (wanted - zoom) * (instant ? 1 : 1 - Math.exp(-seconds * EASE));
      if (Math.abs(wanted - zoom) < 0.0005) zoom = wanted;
      const now = controls.getAzimuthalAngle();
      const moved = angle === null ? 0 : Math.atan2(Math.sin(now - angle), Math.cos(now - angle));
      angle = now;
      // 카메라가 오른쪽으로 돌면 화면 속 강아지는 왼쪽으로 돈다
      return seconds > 0
        ? { turn: (-moved * 180) / Math.PI / seconds, grow: Math.log(zoom / before) / seconds }
        : { turn: 0, grow: 0 };
    },
    dispose() { element.removeEventListener("wheel", onWheel); },
  };
}
