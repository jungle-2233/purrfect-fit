/** "#rrggbb". 못 읽었으면 null */
export type LookColor = string | null;

/**
 * 기본 강아지를 닮은 강아지로 바꾸는 특징 값. tools/dog-model이 사진에서 읽어 만든다.
 * 못 읽은 값은 null이고, null이면 기본 강아지의 모양을 그대로 쓴다.
 * 보여주기용이다. 옷 사이즈 판정에는 쓰지 않는다.
 */
export type DogLook = {
  version: 1;
  ears: {
    /** prick: 선 귀, semi: 반 접힌 귀, drop: 늘어진 귀 */
    shape: "prick" | "semi" | "drop" | null;
    /** 기본 귀 길이의 몇 배인지 */
    length: number | null;
  };
  /** base는 온몸의 바탕색이고, 나머지는 그 부위만 덮어쓴다. */
  colors: {
    base: LookColor;
    back: LookColor;
    belly: LookColor;
    chest: LookColor;
    legs: LookColor;
    head: LookColor;
    muzzle: LookColor;
    tail: LookColor;
    ears: LookColor;
  };
  /** 0은 곧은 털, 1은 기본 강아지만큼 곱슬곱슬한 털 */
  curl: number | null;
  /** 기본 털 길이의 몇 배인지 */
  furLength: number | null;
  /** 등 길이와 견준 비율이 기본 강아지의 몇 배인지 */
  ratios: {
    legs: number | null;
    tail: number | null;
    head: number | null;
    muzzle: number | null;
  };
};
