/** "#rrggbb". 못 읽었으면 null */
export type LookColor = string | null;

/**
 * 기본 강아지를 닮은 강아지로 바꾸는 특징 값. tools/dog-model이 사진에서 읽어 만든다.
 * 못 읽은 값은 null이고, null이면 기본 강아지의 모양을 그대로 쓴다.
 * 보여주기용이다. 옷 사이즈 판정에는 쓰지 않는다.
 */
export type DogLook = {
  /** 2: ratios가 배율에서 사진에서 잰 값으로 바뀌고 colors.white가 생겼다. */
  version: 2;
  ears: {
    /** prick: 선 귀, semi: 반 접힌 귀, drop: 늘어진 귀 */
    shape: "prick" | "semi" | "drop" | null;
    /** 기본 귀 길이의 몇 배인지 */
    length: number | null;
  };
  /**
   * base는 온몸의 바탕색이고, 나머지는 그 부위만 덮어쓴다.
   * 기본 강아지에 색 있는 털과 흰 털이 함께 있으면 색 있는 털에만 쓴다. white는 흰 털의 색이다.
   */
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
    white: LookColor;
  };
  /**
   * 흰 털과 색 있는 털이 함께 있을 때 흰 털이 차지하는 비율(0~1). 두 색이 아니면 null이다.
   * 한 색 3D는 이것을 보고 더 넓은 쪽 색을 온몸에 쓴다. 이 칸이 생기기 전에 만든 값에는 없다.
   */
  whiteShare?: number | null;
  /** 0은 곧은 털, 1은 기본 강아지만큼 곱슬곱슬한 털 */
  curl: number | null;
  /** 기본 털 길이의 몇 배인지 */
  furLength: number | null;
  /** 옆모습에서 잰 비율. 몸통 길이로 나눈 값이고, muzzle만 눈가의 얼굴 두께로 나눈다. */
  ratios: {
    legs: number | null;
    tail: number | null;
    head: number | null;
    muzzle: number | null;
  };
};
