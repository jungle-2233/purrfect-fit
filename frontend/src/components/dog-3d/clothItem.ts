/** 옷의 실제 치수 한 줄(cm). 둘레는 단면이 아니라 한 바퀴 길이다. 표에 없는 값은 비우거나 null */
export type ClothSize = {
  sizeLabel: string;
  neckCm: number;
  /** 판초처럼 몸을 감싸지 않는 옷에는 없다. */
  chestCm: number | null;
  /** 목솔기에서 밑단까지 */
  backCm: number;
  /** 세운 목이나 접힌 목의 높이 */
  collarCm?: number;
  sleeveCm?: number;
  /** 목솔기에서 배 쪽 밑단까지 */
  bellyCm?: number;
  /** 판초의 가로 폭 */
  widthCm?: number;
};

/**
 * 3D로 입힐 옷 한 벌. tools/dog-clothes가 펼친 상품 사진과 사이즈표로 만든다.
 * 입은 모습을 보여주는 데만 쓴다. 옷 사이즈 판정에는 쓰지 않는다.
 */
export type ClothItem = {
  productId: string;
  name: string;
  color: string;
  /** 옷의 틀. 여기에 없는 종류는 3D로 입히지 못한다. */
  templateType: "vest" | "tshirt" | "poncho";
  sizes: ClothSize[];
  material: {
    thicknessMm?: number;
    /** 끈이나 벨크로로 몸에 맞춰 조이는 옷 */
    adjustable?: boolean;
    /** 무늬의 결이 올록볼록해 보이는 정도 */
    bump?: number;
  };
  /** 옷 안쪽 색 */
  lining: string;
  fringeColor?: string;
  /** 무늬 그림. item.json이 있는 폴더 기준 */
  textureUrl: string;
  /** 사진에서 잰 비율. 옷 틀만 읽는다. */
  shape: Record<string, unknown>;
  /** 사진에서 찾은 점. 다시 만들거나 고칠 때 본다. */
  points: Record<string, unknown>;
  status: "draft" | "ready" | "unsupported";
};

/** 강아지에게 입힐 옷과 사이즈 */
export type DogOutfit = {
  item: ClothItem;
  sizeLabel: string;
  /** 무늬 그림이 있는 폴더 주소. "/"로 끝난다. */
  baseUrl: string;
};
