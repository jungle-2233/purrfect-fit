import { useId } from "react";
import { EmptyFloor } from "./EmptyFloor";

// 길이는 모두 EmptyFloor.tsx의 그림 단위다. 받침의 가운데는 x = 215이고, 받침 윗면은 y = 253~399에 있다.
const FEET_Y = 352; // 3D를 만드는 동안 도는 사진(pet-agent의 paper-stage.js)과 발이 같은 자리에 온다
const STICKER = { width: 380, height: 340 }; // 도는 사진(animated/paper.js)과 같은 크기
const PHOTO = { width: 224, height: 280 };
const FRAME = 7;

export interface DogPicture {
  /** 사진에서 오려 낸, 배경이 투명한 강아지. 없으면 올린 사진을 보여준다. */
  sticker: string | null | undefined;
  photo: string | null;
}

/** 3D 대신 받침 위에 세운 내 강아지 사진. 부모 크기를 꽉 채운다. */
export function PhotoDog({ sticker, photo }: DogPicture) {
  const clipId = useId();
  const shadowId = useId();
  const x = 215 - PHOTO.width / 2;
  const y = FEET_Y - FRAME - PHOTO.height;
  return (
    <div role="img" aria-label="올린 사진 속 내 강아지" className="size-full">
      <EmptyFloor>
        <radialGradient id={shadowId}>
          <stop offset="0" stopColor="#3c2d23" stopOpacity="0.36" />
          <stop offset="1" stopColor="#3c2d23" stopOpacity="0" />
        </radialGradient>
        {(sticker || photo) && <ellipse cx="215" cy={FEET_Y - 8} rx="150" ry="27" fill={`url(#${shadowId})`} />}
        {sticker ? (
          <image href={sticker} x={215 - STICKER.width / 2} y={FEET_Y - STICKER.height} {...STICKER} preserveAspectRatio="xMidYMax meet" />
        ) : photo && (
          <>
            <clipPath id={clipId}>
              <rect x={x} y={y} {...PHOTO} rx="16" />
            </clipPath>
            <rect x={x - FRAME} y={y - FRAME} width={PHOTO.width + FRAME * 2} height={PHOTO.height + FRAME * 2} rx="22" fill="#fff" />
            <image href={photo} x={x} y={y} {...PHOTO} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clipId})`} />
          </>
        )}
      </EmptyFloor>
    </div>
  );
}
