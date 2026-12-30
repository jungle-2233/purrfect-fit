// 3D로 신겨 볼 신발. 모두 실제 상품의 사진을 보고 만들었고 색도 사진에서 쟀다.
// 크기는 강아지 발에 맞춰 만들므로 사이즈 판정에는 쓰지 않는다.
const gogo = { productId: "pf-216664", name: "도그아이 강아지 신발 미끄럼방지 생활방수 고고슈즈", kind: "boot" },
  trex = { productId: "biteme-1000030517", name: "러프웨어 그립 트렉스 반려견 신발", kind: "sneaker" },
  crocs = { productId: "pf-210507", name: "크레용펫 냥록스 애견 신발 촬영 소품 2P", kind: "clog" };

export const FOOTWEAR = [
  { ...gogo, id: "gogo-yellow", color: "옐로우", colorCode: "#f4be10", belt: "#1f4aa3", lining: "#e8c56a", label: "supp-yellow.webp" },
  { ...gogo, id: "gogo-beige", color: "베이지", colorCode: "#cbb8a4", belt: "#b0875b", lining: "#d9c6b4", label: "supp-beige.webp" },
  { ...gogo, id: "gogo-gray", color: "그레이", colorCode: "#6b6e74", belt: "#4e5156", lining: "#777a80", label: "supp-gray.webp" },
  { productId: "biteme-1000041915", id: "chick-rain", name: "냥슬아치 오늘멍냥 병아리 방수신발 레인부츠", color: "옐로우", kind: "rain", colorCode: "#f7c40a", belt: "#f0d420", label: "hipidog.webp", faces: ["chick.webp", "egg.webp"] },
  { productId: "biteme-1000012486", id: "pawz-red", name: "포우즈 PAWZ 편안한 반려견 신발", color: "레드", kind: "balloon", colorCode: "#e0201c" },
  { productId: "biteme-1000003846", id: "pawz-black", name: "포우즈 PAWZ 편안한 반려견 신발 블랙", color: "블랙", kind: "balloon", colorCode: "#1f2023" },
  { ...trex, id: "trex-lichen", color: "Lichen Green", texture: "trex-lichen.webp", belt: "#5d6266", line: "#1fb0b4", soleColor: "#17a59c" },
  { ...trex, id: "trex-red", color: "Red Sumac", texture: "trex-red.webp", belt: "#5d6266", line: "#c9ccd0", soleColor: "#8f2f28" },
  { ...trex, id: "trex-black", color: "Obsidian Black", texture: "trex-black.webp", belt: "#3d4043", line: "#8c9094", soleColor: "#2c2e31" },
  { ...crocs, id: "crocs-pink", color: "핑크", colorCode: "#ee9fc4" },
  { ...crocs, id: "crocs-green", color: "그린", colorCode: "#93c70f" },
  { ...crocs, id: "crocs-blue", color: "블루", colorCode: "#58b9dd" },
  { ...crocs, id: "crocs-yellow", color: "옐로우", colorCode: "#f0cf12" },
];
