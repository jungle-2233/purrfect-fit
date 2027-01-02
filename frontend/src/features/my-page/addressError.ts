const failures = {
  list: "배송지 목록을 불러오지 못했어요.",
  save: "배송지를 저장하지 못했어요.",
  delete: "배송지를 삭제하지 못했어요.",
  default: "기본 배송지를 변경하지 못했어요.",
};

export type AddressAction = keyof typeof failures;

export function addressError(action: AddressAction, error?: { status: number; message: string }) {
  if (error?.status === 401) return "다시 로그인해 주세요.";
  if (error?.status === 404) return "배송지를 찾을 수 없어요. 페이지를 새로고침해 주세요.";
  if (error?.status === 409) {
    if (error.message === "배송지는 최대 10개까지 등록할 수 있습니다.") return error.message;
    return "로그인 계정이 변경됐어요. 페이지를 새로고침해 주세요.";
  }
  if (action === "save" && error?.status === 422) {
    return "이름, 휴대폰 번호, 우편번호와 주소를 확인해 주세요.";
  }
  return failures[action] + " 잠시 후 다시 시도해 주세요.";
}
