import { SAMPLE_CATALOG } from "@/entities/product/catalog";

export type ProductDescription = { headline: string; intro: string; features: [title: string, desc: string][] };

// shortcut: 상품 설명 API가 없어 사진과 등록된 태그만 보고 쓴 예시 글이다. 백엔드에 상품 설명이 생기면 이 목록을 지우고 API 값으로 바꾼다.
// 소재, 치수, 원료 비율, 효능은 확인된 자료가 없으니 여기에 적지 않는다.
export const descriptions: Record<string, ProductDescription> = {
  "prod-baileypet-snowpop": {
    headline: "포근한 겨울 산책,\n차분한 블루 한 벌.",
    intro: "겨울 산책에 어울리는 조끼 모양의 패딩이에요.",
    features: [
      ["소매 없는 조끼 모양", "앞다리를 덮지 않는 모양이에요."],
      ["등 쪽 고리", "등 위쪽에 고리가 달려 있어요."],
      ["차분한 색감", "잔잔한 블루 톤이라 다른 용품과 맞추기 쉬워요."],
    ],
  },
  "prod-moyapet-vest": {
    headline: "꽃무늬 하나로,\n산책길이 화사하게.",
    intro: "꽃무늬가 돋보이는 누빔 조끼예요.",
    features: [
      ["화사한 꽃무늬", "작은 꽃무늬가 몸판 전체에 들어가 있어요."],
      ["다리 끼움 없음", "다리를 소매에 끼우지 않고 입혀요."],
      ["방한용 누빔", "쌀쌀한 날 입히기 좋은 누빔 조끼예요."],
    ],
  },
  "prod-dogwag-tweed": {
    headline: "산책도 외출도,\n단정한 트위드로.",
    intro: "트위드 느낌의 옷과 하네스를 하나로 합친 조끼예요.",
    features: [
      ["하네스 일체형", "옷과 하네스를 따로 챙기지 않아도 돼요."],
      ["카라와 주머니 장식", "둥근 카라와 주머니 장식이 있어요."],
      ["레이스 밑단", "밑단에 레이스가 달려 있어요."],
    ],
  },
  "prod-dogi-mustang": {
    headline: "보송한 안감으로,\n겨울 산책을 포근하게.",
    intro: "스웨이드 느낌의 겉면에 보송한 안감을 더한 겨울 외투예요.",
    features: [
      ["보송한 안감", "목과 가장자리에 보송한 안감이 보여요."],
      ["다리 끼움 없음", "다리를 소매에 끼우지 않고 입혀요."],
      ["버클 여밈", "버클로 채워서 입혀요."],
    ],
  },
  "prod-petbeo-harness": {
    headline: "매일 하는 산책,\n가볍게 채우고 출발.",
    intro: "등에서 H 모양으로 이어지는 산책용 하네스예요.",
    features: [
      ["H형 모양", "목과 가슴을 두르는 끈이 등에서 이어져요."],
      ["다리 끼움 없음", "다리를 끼우지 않고 채워요."],
      ["다양한 무늬", "사진에 분홍, 주황, 파랑 무늬가 있어요."],
    ],
  },
  "prod-wisetail-food": {
    headline: "오븐에 구운 한 끼,\n매일의 밥그릇에.",
    intro: "오븐베이크 방식의 강아지 사료예요.",
    features: [
      ["오븐베이크", "이름처럼 오븐에 구운 사료예요."],
      ["1.3kg 한 봉", "용량은 1.3kg 한 가지예요."],
      ["먹이기 전 원료 확인", "알레르기가 있다면 포장지의 원료를 꼭 확인해 주세요."],
    ],
  },
  "prod-drnuto-salmon": {
    headline: "연어로 채운,\n작은 보상 한 조각.",
    intro: "연어를 주원료로 한 강아지 간식이에요.",
    features: [
      ["주원료 연어", "등록된 주원료는 연어예요."],
      ["부드러운 식감", "부드러운 식감으로 등록된 간식이에요."],
      ["45g 소포장", "외출할 때 챙기기 좋은 크기예요."],
    ],
  },
  "prod-thereal-salmon": {
    headline: "한 번에 하나,\n여행길 연어 간식.",
    intro: "연어 필렛을 하나씩 포장한 강아지 간식이에요.",
    features: [
      ["주원료 연어", "등록된 주원료는 연어예요."],
      ["부드러운 식감", "부드러운 식감으로 등록된 간식이에요."],
      ["20g 소포장", "한 봉씩 챙겨 나가기 좋아요."],
    ],
  },
  "prod-pposiraegi-cube": {
    headline: "작은 큐브 하나로,\n칭찬 시간을 즐겁게.",
    intro: "큐브 모양의 동결건조 간식이에요.",
    features: [
      ["동결건조 간식", "동결건조 방식으로 만든 간식이에요."],
      ["큐브 모양", "작은 조각이라 하나씩 꺼내 주기 좋아요."],
      ["뚜껑 있는 통", "통에 담겨 있어 먹고 닫아 둘 수 있어요."],
    ],
  },
  "prod-jogong-goatmilk": {
    headline: "하나씩 뜯어 주는,\n산양유 스틱 간식.",
    intro: "산양유 간식을 스틱으로 나눠 담았어요.",
    features: [
      ["스틱 포장", "하나씩 뜯어서 줄 수 있어요."],
      ["15g씩 4개", "15g짜리 스틱 4개가 들어 있어요."],
      ["외출할 때 간편하게", "필요한 만큼만 챙겨 나갈 수 있어요."],
    ],
  },
  "prod-snow-shoes": {
    headline: "눈길 산책도,\n발끝까지 든든하게.",
    intro: "눈길 산책을 위한 미끄럼 방지 신발이에요.",
    features: [
      ["눈길용 신발", "눈 오는 날 산책할 때 신겨요."],
      ["미끄럼 방지", "미끄럼 방지용으로 나온 신발이에요."],
      ["발 둘레 확인", "아직 발 둘레 정보가 없어요. 사기 전에 치수를 확인해 주세요."],
    ],
  },
  "prod-padding-b": {
    headline: "등에서 여미는,\n간편한 겨울 패딩.",
    intro: "등판 지퍼로 여미는 겨울 패딩이에요.",
    features: [
      ["등판 지퍼", "등 쪽 지퍼로 여며요."],
      ["다리 끼움 없음", "다리를 소매에 끼우지 않고 입혀요."],
      ["두 가지 색 배색", "초록과 검정이 나뉜 디자인이에요."],
    ],
  },
  "prod-padding-a": {
    headline: "눈에 띄는 색으로,\n겨울 산책을 산뜻하게.",
    intro: "등을 덮어 입히는 누빔 모양의 겨울 외투예요.",
    features: [
      ["덮어 입는 모양", "등 위로 덮어서 입혀요."],
      ["버클 여밈", "버클로 채워서 입혀요."],
      ["선명한 주황색", "멀리서도 눈에 잘 띄는 색이에요."],
    ],
  },
  "prod-fleece-allinone": {
    headline: "목부터 다리까지,\n폭신하게 감싸요.",
    intro: "다리까지 끼워 입히는 겨울 올인원이에요.",
    features: [
      ["올인원 모양", "몸통과 다리를 함께 감싸요."],
      ["다리 끼움 있음", "다리를 끼워 입히니, 싫어하는 아이는 먼저 확인해 주세요."],
      ["폭신한 겉면", "보송보송한 후리스 느낌이에요."],
    ],
  },
  "prod-gatigati-bag": {
    headline: "창밖을 보며,\n함께 떠나는 외출.",
    intro: "투명한 창이 있는 등에 메는 이동가방이에요.",
    features: [
      ["넓은 투명 창", "안에서 밖을 볼 수 있고, 밖에서도 아이가 보여요."],
      ["옆면 망사", "옆면이 망사로 되어 있어요."],
      ["등에 메는 모양", "등에 메서 두 손이 자유로워요."],
    ],
  },
};

const sample = (productId: string) => SAMPLE_CATALOG.find(product => product.productId === productId);

export const reviewSummary = (productId: string) => sample(productId)?.review.summary ?? null;
export const mainIngredients = (productId: string) => sample(productId)?.ingredients ?? [];
