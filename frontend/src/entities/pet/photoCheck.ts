import { fetchWithLogin } from "@/lib/apiClient";
import { MAKER_URL } from "./customDog";
import type { PetImage, PetImageAngle } from "./types";

/**
 * 고른 사진이 3D를 만들기에 좋은지 서버에 묻는다(tools/dog-model의 photo_check.py). 기준은 서버에 있고, 여기서는 말과 막을지만 정한다.
 * 서버가 꺼져 있거나 바빠서 답을 못 받으면 문제가 없는 것으로 본다. 확인을 못 했다고 등록을 막지 않는다.
 */

export type PhotoProblem =
  | "no_dog"
  | "no_face"
  | "too_dark"
  | "side_face"
  | "front_view"
  | "dark"
  | "bright"
  | "blurry"
  | "small"
  | "many";
export type PhotoAdvice = {
  text: string;
  /** 다른 사진을 고르거나 그대로 쓰겠다고 할 때까지 만들지 않는다. AI가 잘못 볼 수도 있어서, 그대로 쓰는 길은 늘 열어 둔다 */
  isBlocking: boolean;
  /** 막지 않고 알리기만 하는 화면(개개팅 참여)에서 보일 말 */
  softText: string;
};

const TIMEOUT_MS = 10_000; // 이보다 오래 기다리게 하지 않는다

const tip = (text: string): PhotoAdvice => ({ text, isBlocking: false, softText: text });
const again = (text: string, softText: string): PhotoAdvice => ({ text, isBlocking: true, softText });

const TIPS: Record<PhotoProblem, PhotoAdvice> = {
  no_dog: tip("강아지를 찾지 못했어요. 3D를 만들 때 이 사진은 빼고 만들어요."),
  no_face: tip("얼굴이 잘 안 보여요. 눈과 코가 보이면 더 닮아요."),
  too_dark: tip("너무 어두워요. 밝은 곳에서 찍어야 털색이 비슷하게 나와요."),
  // 3D는 사진의 방향을 스스로 알아봐서 칸을 바꿔 넣어도 똑같이 나온다. 그 방향의 사진이 아예 없을 때 덜 닮으므로 막지 않고 묻기만 한다
  side_face: tip("옆모습 같아요. 정면 사진이 맞나요? 두 눈이 다 보이면 얼굴이 더 닮아요."),
  front_view: tip("정면 사진 같아요. 옆에서 찍은 사진이 맞나요? 옆모습이 보이면 몸 무늬가 더 닮아요."),
  dark: tip("사진이 어두워요. 밝은 곳에서 찍으면 털색이 더 비슷해요."),
  bright: tip("빛이 너무 세요. 그늘에서 찍으면 털색이 더 비슷해요."),
  blurry: tip("사진이 흐려요. 또렷한 사진이면 더 닮아요."),
  small: tip("강아지가 멀리 있어요. 더 가까이에서 찍으면 더 닮아요."),
  many: tip("다른 강아지도 보여요. 한 마리만 나오면 더 정확해요."),
};

/** 정면은 이 사진이 얼굴을 정해서, 강아지나 얼굴이 안 보이거나 털색을 알 수 없게 어두우면 다시 고르게 한다. */
const FRONT_TIPS: Partial<Record<PhotoProblem, PhotoAdvice>> = {
  no_dog: again("강아지가 안 보여요. 크게 나온 사진으로 다시 골라 주세요.", "강아지를 찾지 못했어요. 이대로면 3D가 안 만들어질 수 있어요."),
  too_dark: again("너무 어두워요. 밝은 곳에서 찍은 사진으로 다시 골라 주세요.", TIPS.too_dark.text),
  no_face: again("얼굴이 안 보여요. 눈과 코가 보이는 사진으로 다시 골라 주세요.", TIPS.no_face.text),
};

const BACK_TIPS: Partial<Record<PhotoProblem, PhotoAdvice>> = {
  front_view: tip("정면 사진 같아요. 뒤에서 찍은 사진이 맞나요?"),
};

const ANGLE_TIPS: Partial<Record<PetImageAngle, Partial<Record<PhotoProblem, PhotoAdvice>>>> = { front: FRONT_TIPS, back: BACK_TIPS };

export function adviceOf(problem: string | null, angle: PetImageAngle): PhotoAdvice | null {
  if (problem === null || !(problem in TIPS)) return null;
  const known = problem as PhotoProblem;
  return ANGLE_TIPS[angle]?.[known] ?? TIPS[known];
}

/** 사진 한 장을 보내 확인한다. 서버는 이 사진을 미리 읽어 두기도 해서, 다 고르고 만들기 시작하면 읽는 시간이 빠진다. */
export async function checkPetPhoto({ angle, imageUrl }: PetImage): Promise<PhotoAdvice | null> {
  try {
    const response = await fetchWithLogin(`${MAKER_URL}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ angle, imageUrl }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`사진을 확인하지 못했어요. (${response.status})`);
    return adviceOf(((await response.json()) as { problem: string | null }).problem, angle);
  } catch (error) {
    console.warn("사진을 확인하지 않고 그대로 써요.", error);
    return null;
  }
}
