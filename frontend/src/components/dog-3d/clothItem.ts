import type { KINDS } from "./clothes/kinds";

/** 옷의 실제 치수 한 줄(cm). 둘레는 단면이 아니라 한 바퀴 길이다. 표에 없는 값은 비우거나 null */
export type ClothSize = {
  sizeLabel: string;
  /** 옵션마다 모양이 다른 모자일 때 그 옵션의 headwear id */
  headwear?: string;
  neckCm: number;
  /** 판초처럼 몸을 감싸지 않는 옷에는 없다. */
  chestCm: number | null;
  /** 목솔기에서 밑단까지. 하네스에는 없다. */
  backCm: number | null;
  /** 세운 목이나 접힌 목의 높이 */
  collarCm?: number | null;
  sleeveCm?: number | null;
  /** 올인원의 뒷다리 길이 */
  legCm?: number;
  /** 목솔기에서 배 쪽 밑단까지 */
  bellyCm?: number;
  /** 판초의 가로 폭 */
  widthCm?: number;
  /** 하네스를 가장 조였을 때의 목과 가슴. neckCm과 chestCm은 가장 늘렸을 때다. */
  neckMinCm?: number;
  chestMinCm?: number;
  /** 하네스의 목 끈과 가슴 끈을 등에서 잇는 끈의 길이. 사이즈표에는 "등길이"로 적혀 있다. */
  barCm?: number;
  /** 하네스의 가슴 받침과 등판의 폭, 끈의 폭 */
  padCm?: number;
  plateCm?: number;
  strapMm?: number;
  /** 하네스에 단 인형의 크기(1 = 적힌 그대로) */
  plushScale?: number;
};

/** 옷에 붙이는 부품. 이름마다 적는 값은 clothes/의 같은 이름 파일과 trims, hardware에 있다. */
type ClothPart =
  | "hood"
  | "lapel"
  | "skirt"
  | "frill"
  | "pockets"
  | "buttons"
  | "zipper"
  | "ring"
  | "cords"
  | "straps"
  | "velcro"
  | "lining"
  | "raised"
  | "plush";

/**
 * 3D로 입힐 옷 한 벌. tools/dog-clothes가 펼친 상품 사진과 사이즈표로 만든다.
 * 입은 모습을 보여주는 데만 쓴다. 옷 사이즈 판정에는 쓰지 않는다.
 */
export type ClothItem = {
  productId: string;
  name: string;
  color: string;
  /** 모자면 headwear/items.js의 id. 머리에 맞춰 만들므로 sizes에는 이름만 적고 아래 값은 쓰지 않는다. */
  headwear?: string;
  /** 신발이면 footwear/items.js의 id. 발에 맞춰 만들므로 headwear와 같이 sizes에는 이름만 적는다. */
  footwear?: string;
  /** 옷의 종류(패딩 조끼, 니트, 후드티…). 적으면 아래 값은 종류의 기본값(clothes/kinds.js)과 다른 것만 적어도 된다. */
  kind?: keyof typeof KINDS;
  /** 옷의 틀. 여기에 없는 종류는 3D로 입히지 못한다. kind가 있으면 비워도 된다. */
  templateType?: "vest" | "tshirt" | "poncho" | "coverall" | "harness";
  sizes: ClothSize[];
  /** 상품에 사이즈표가 없어 치수를 짐작했는지 */
  sizesGuessed?: boolean;
  material?: {
    thicknessMm?: number;
    /** 끈이나 벨크로로 몸에 맞춰 조이는 옷 */
    adjustable?: boolean;
    /** 무늬의 결이 올록볼록해 보이는 정도 */
    bump?: number;
    /** 몸판 옷감의 결과, 목·소매 끝·밑단 띠의 결. 이름은 clothes/weave.js에 있다. */
    weave?: string;
    trim?: string;
  };
  /** 누빔(clothes/relief.js). null이면 종류의 누빔을 뺀다. */
  relief?: Record<string, unknown> | null;
  /** 부품. null로 적으면 종류의 부품을 뺀다. */
  parts?: Partial<Record<ClothPart, Record<string, unknown> | Record<string, unknown>[] | null>>;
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
  /** 무늬 그림이 있는 폴더 주소. "/"로 끝난다. 비어 있으면 item.textureUrl이 전체 주소다. */
  baseUrl: string;
  /** 마우스를 올려서 곧 누를 것 같은 옷인지. 미리 만들 때 맨 먼저 만든다. */
  isAimed?: boolean;
  /** 아직 안 입어 본 옷의 다른 사이즈인지. 미리 만들어 브라우저에만 둔다(clothes/next.js). */
  isSpare?: boolean;
};
