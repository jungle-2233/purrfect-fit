import { useEffect, useRef, useState, type RefObject } from "react";
import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";

type Stage = { readonly turn: number; setStill(on: boolean): void; dispose(): void };

interface PaperDogProps {
  /** 배경이 투명한 강아지 그림 */
  picture: string;
  message: string;
  /** 돌리지 않고 앞모습만 보여준다. */
  still: boolean;
  /** 지금까지 돈 바퀴 수를 묻는 함수를 넣어 준다. 뛰어넘는 장면이 이 모습에서 이어진다. */
  turnRef: RefObject<() => number>;
}

/** 3D를 만드는 동안 받침 위에서 종이처럼 팔랑팔랑 도는 강아지 사진. 부모 크기를 꽉 채운다. */
export function PaperDog({ picture, message, still, turnRef }: PaperDogProps) {
  const box = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    let made: Stage | undefined;
    import("./paper-stage")
      .then(({ createPaperStage }) => createPaperStage(box.current, picture))
      .then((next: Stage) => {
        made = next;
        if (stopped) made.dispose();
        else setStage(made);
      })
      .catch(() => {
        if (!stopped) setFailed(true); // 3D를 못 그리는 기기에서는 사진을 세워만 둔다
      });
    return () => {
      stopped = true;
      made?.dispose();
    };
  }, [picture]);

  useEffect(() => {
    stage?.setStill(still);
    turnRef.current = () => stage?.turn ?? 0;
  }, [stage, still, turnRef]);

  return (
    <div className="absolute inset-0 z-[1]">
      <EmptyFloor />
      <div ref={box} role="img" aria-label="올린 사진 속 내 강아지" className="absolute inset-0">
        {failed && <img src={picture} alt="" width={300} height={300} className="absolute bottom-[24%] left-1/2 h-[58%] w-auto -translate-x-1/2 object-contain" />}
      </div>
      <p role="status" className="shadow-pawfit-sm absolute bottom-[12px] left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-white px-[16px] py-[7px] text-[13px] font-bold text-brand">
        <span aria-hidden className="size-[13px] animate-spin rounded-full border-2 border-brand-soft border-t-brand motion-reduce:hidden" />
        {message}
      </p>
    </div>
  );
}
