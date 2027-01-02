/** 첫 화면에서 강아지가 차례로 보여 주는 서비스. scene은 dog-3d/animated/services.js의 장면 이름이고, 없으면 옷만 갈아입는다. */
type Service = {
  id: "dress" | "walk" | "vet" | "hotel";
  scene: "walk" | "vet" | "hotel" | null;
  /** 이 장면에서 입을 옷 [public 안의 폴더, 사이즈]. 여러 벌이면 시간을 똑같이 나눠 갈아입는다. */
  looks: [string, string][];
  seconds: number;
};

export const SERVICES: Service[] = [
  { id: "dress", scene: null, seconds: 9.2, looks: [["service-show/fleece-bee", "M"], ["product-clothes/headwear-party-pink-heart", "M"]] },
  { id: "walk", scene: "walk", seconds: 3.4, looks: [["product-clothes/harness-cotton-blue", "M"]] },
  { id: "vet", scene: "vet", seconds: 3.2, looks: [] },
  { id: "hotel", scene: "hotel", seconds: 3.6, looks: [] },
];
