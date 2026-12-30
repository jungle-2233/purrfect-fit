import { useLayoutEffect, useRef } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";

/**
 * 무대의 강아지를 화면 가득한 들판으로 데려간다. 들판을 누르면 그리로 뛰어간다.
 * 3D를 열지 못했거나 움직임을 줄인 기기에서는 들판이 열리지 않고 무대가 그대로 남는다.
 */
export function WalkField({ isOpen, onOpen }: { isOpen: boolean; onOpen: (isOpen: boolean) => void }) {
  const { stage } = useShownStage();
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!stage) return;
    let stopped = false;
    stage.enterField(box.current!).then(
      (isOut) => !stopped && isOut && onOpen(true),
      (error: unknown) => console.error("들판을 펼치지 못했어요.", error),
    );
    return () => {
      stopped = true;
      stage.leaveField();
      onOpen(false);
    };
  }, [stage, onOpen]);

  return (
    <div
      ref={box}
      role="img"
      aria-label="푸른 들판에 있는 우리 강아지"
      className={`fixed inset-0 z-0 touch-pan-y transition-opacity duration-500 motion-reduce:transition-none [&_canvas]:size-full ${isOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
    />
  );
}
