export const TOP_CATEGORIES = [
  "사료",
  "간식",
  "영양제·건강",
  "의류·패션",
  "산책·외출",
  "위생·배변·목욕",
  "리빙·식기",
  "장난감·훈련",
] as const;

export type TopCategory = (typeof TOP_CATEGORIES)[number];

export interface CategoryMenuLink {
  label: string;
  query: string;
}

export interface CategoryMenuGroup {
  category: TopCategory;
  items: CategoryMenuLink[];
}

export const CATEGORY_MENU_GROUPS: CategoryMenuGroup[] = [
  {
    category: "사료",
    items: [
      { label: "건식", query: "건식" },
      { label: "소프트", query: "소프트" },
      { label: "습식(주식캔·파우치)", query: "습식" },
      { label: "화식·생식", query: "화식" },
      { label: "에어·동결건조", query: "동결건조" },
      { label: "분유", query: "분유" },
      { label: "처방식", query: "처방식" },
    ],
  },
  {
    category: "간식",
    items: [
      { label: "덴탈껌", query: "덴탈껌" },
      { label: "수제간식", query: "수제간식" },
      { label: "육포·저키·사사미", query: "육포" },
      { label: "동결·건조", query: "동결건조" },
      { label: "트릿·필렛", query: "트릿" },
      { label: "캔·파우치", query: "캔" },
      { label: "스틱·우유·음료", query: "스틱" },
      { label: "비스켓·쿠키", query: "비스켓" },
      { label: "파우더·토핑", query: "파우더" },
    ],
  },
  {
    category: "영양제·건강",
    items: [
      { label: "유산균·장", query: "유산균" },
      { label: "관절·뼈", query: "관절" },
      { label: "피부·피모", query: "피부" },
      { label: "눈·눈물", query: "눈물" },
      { label: "종합영양", query: "종합영양" },
      { label: "의약외품", query: "의약외품" },
    ],
  },
  {
    category: "의류·패션",
    items: [
      { label: "패딩·코트", query: "패딩" },
      { label: "조끼", query: "조끼" },
      { label: "티셔츠·후드", query: "티셔츠" },
      { label: "올인원", query: "올인원" },
      { label: "쿨소재", query: "쿨" },
      { label: "신발", query: "신발" },
      { label: "모자·스카프·액세서리", query: "액세서리" },
    ],
  },
  {
    category: "산책·외출",
    items: [
      { label: "하네스(가슴줄)", query: "하네스" },
      { label: "목줄", query: "목줄" },
      { label: "리드줄", query: "리드줄" },
      { label: "배변봉투", query: "배변봉투" },
      { label: "휴대용 물병·산책가방", query: "산책가방" },
      { label: "야간 안전등·인식표", query: "인식표" },
      { label: "이동장·가방", query: "이동가방" },
      { label: "유모차", query: "유모차" },
      { label: "카시트", query: "카시트" },
    ],
  },
  {
    category: "위생·배변·목욕",
    items: [
      { label: "배변패드", query: "배변패드" },
      { label: "배변판", query: "배변판" },
      { label: "기저귀", query: "기저귀" },
      { label: "탈취제", query: "탈취제" },
      { label: "치약·칫솔", query: "치약" },
      { label: "샴푸·린스", query: "샴푸" },
      { label: "미용가위·브러시·발톱깎이", query: "미용" },
    ],
  },
  {
    category: "리빙·식기",
    items: [
      { label: "하우스", query: "하우스" },
      { label: "방석·쿠션", query: "방석" },
      { label: "계단·논슬립 매트", query: "계단" },
      { label: "울타리·안전문", query: "울타리" },
      { label: "식기·급수기·자동급식기", query: "급식기" },
      { label: "사료통", query: "사료통" },
    ],
  },
  {
    category: "장난감·훈련",
    items: [
      { label: "노즈워크", query: "노즈워크" },
      { label: "인형", query: "인형" },
      { label: "공", query: "공" },
      { label: "터그놀이", query: "터그" },
      { label: "훈련용품", query: "훈련" },
    ],
  },
];
