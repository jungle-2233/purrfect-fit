/** 상대에게 보이는 강아지. 표시 이름, 이메일, 정확한 몸무게와 치수는 서버가 보내지 않는다. */
export type PenpalDog = {
  petId: string;
  name: string;
  breed: string | null; // 공통코드 BREED
  ageMonths: number | null;
  /** 몸무게에서 소수점을 버린 값. 4면 "4kg대" */
  weightBandKg: number | null;
  imageUrl: string | null;
};

/** 이 상대가 나온 까닭: 견종이 같다, 몸무게 차이가 2kg 이내다, 맞는 상대가 없어 전체에서 골랐다 */
export type DrawReason = "breed" | "weight" | "random";

export type PenpalState = {
  /** 개개팅에 참여하고 있는지 */
  isOn: boolean;
  /** 지금 뽑힌 상대. 만날 상대가 없으면 null */
  drawn: { dog: PenpalDog; reason: DrawReason } | null;
  redrawsLeft: number;
  /** 첫 편지에 답장할 수 있는 시간. 도구 푸딩에서는 짧아진다. */
  replyLimitMinutes: number;
};
