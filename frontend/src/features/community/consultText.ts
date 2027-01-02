import { breedName } from "@/entities/pet/breeds";
import { withParticle } from "@/lib/particle";
import { ageOn, monthsOn, toDateString } from "@/lib/date";
import type { Consult, ConsultStatus, ConsultTopic } from "./types";

export const QUESTION_MAX = 300;

/** words는 이 주제로 보는 말이고, example은 주제를 고르면 입력칸에 보이는 예시다. */
export const consultTopics: { topic: ConsultTopic; label: string; words: RegExp; example: string }[] = [
  { topic: "vomiting", label: "구토", words: /구토|토를|토해|토했|토하/, example: "아침에 노란 물을 토했어요" },
  { topic: "diarrhea", label: "설사", words: /설사|묽/, example: "어제부터 변이 묽어요" },
  { topic: "skin", label: "피부", words: /피부|긁|가려|핥/, example: "발을 계속 핥아요" },
  { topic: "food", label: "금지 음식", words: /먹었|먹였|먹어\s*버|먹어도|먹여도|줘도|주면|삼켰|삼킨/, example: "포도 줘도 돼요?" },
  { topic: "vaccination", label: "예방접종", words: /접종|백신/, example: "다음 접종은 언제예요?" },
];

export const CONSULT_STEPS: { status: ConsultStatus; label: string }[] = [
  { status: "sent", label: "보냄" },
  { status: "taken", label: "수의사가 맡음" },
  { status: "answered", label: "답변 도착" },
  { status: "asked", label: "추가 질문" },
  { status: "done", label: "끝" },
];

/** 상담 중 강아지가 하는 말. status는 수의사에게 보낸 상담의 상태다. */
export function consultTitle(topic: ConsultTopic | null, status?: ConsultStatus | null): string {
  if (status === "answered") return "수의사 답변이\n왔어요";
  if (status === "done") return "상담이\n끝났어요";
  if (status) return "수의사 답변을\n기다리고 있어요";
  const picked = consultTopics.find((item) => item.topic === topic);
  return picked ? `${picked.label}, 무엇이\n궁금하세요?` : "어디가\n걱정되세요?";
}

/** 상담에 참고하는 강아지 정보. 모르는 값은 뺀다. 예: "3살 · 말티즈 · 4.5kg · 닭 알레르기" */
export function dogFacts({ birthDate, breed, weightKg, allergies }: Omit<Consult["pet"], "name">, today = toDateString(new Date())): string {
  const years = birthDate ? ageOn(birthDate, today) : 0;
  const age = birthDate && (years > 0 ? `${years}살` : `${monthsOn(birthDate, today)}개월`);
  const allergy = allergies.length > 0 && `${allergies.join(", ")} 알레르기`;
  return [age, breedName(breed), weightKg !== null && `${weightKg}kg`, allergy].filter(Boolean).join(" · ");
}

/** 적어 둔 알레르기 안내. 진단이 아니라 보호자가 적은 것만 다시 알려 준다. */
export function allergyNote({ pet: { name, allergies }, topic }: Pick<Consult, "pet" | "topic">): string | null {
  if (allergies.length === 0 || topic === "vaccination") return null;
  const known = `${withParticle(name, "은", "는")} ${allergies.join(", ")} 알레르기가 있다고 적어 두셨어요.`;
  return `${known} ${topic === "food" ? "먹이기 전에 들어 있는지 확인해 주세요." : "수의사에게 보낼 때 함께 보내요."}`;
}

/** 같은 강아지가 같은 주제로 물어 수의사 답변을 받은 가장 새 상담. sent는 최신순이다. */
export const pastConsult = ({ pet, topic }: Pick<Consult, "pet" | "topic">, sent: Consult[]) =>
  sent.find((item) => topic !== null && item.topic === topic && item.pet.name === pet.name && item.vetAnswer);

// 임시: 사진을 찾는 말과 추가 질문의 위험은 서버가 알려 주지 않아 프론트가 낱말로 고른다. 수의사가 검토한 목록이 아니다. 백엔드 consults/answers.py의 목록과 같게 둔다. 서버가 판단하게 되면 지운다. 상담으로 물은 말은 서버의 isUrgent를 쓴다.
const URGENT = new RegExp([
  // 숨, 목에 걸림
  String.raw`숨(?!바꼭|\s*고르는(\s+사진)?\s*$)|호흡|목에\s*(뭐|뭔|무언|가시|뼈|이물|간식)[\s\S]{0,8}걸[려렸린]`,
  // 의식과 힘
  String.raw`의식|심장이\s*(안|멈)|기절|쓰러|못\s*일어|일어나지\S*\s*못|늘어[져지졌]|축\s*처[져지진졌]|반응(이|도)?\s*(전혀\s*|아예\s*)?없|반응(을|도)?\s*(안|못)\s*[해하]|(힘|기운)(이|도)?\s*(하나도|전혀)\s*없`,
  String.raw`정신(을|도)?\s*(못|잃)`,
  // 발작, 걷지 못함
  String.raw`경련|발작|거품을?\s*(물|토)|경기를\s*(해|하|했|일으)|부들부들\s*떨|비틀|휘청|(다리|몸|목)[이가]?\s*뻣뻣|다리(를|도)?\s*(아예\s*|전혀\s*)?못\s*(써|쓰|움직)|못\s*(걷|걸[어었])|걷지\S*\s*못`,
  // 잇몸이나 혀 색
  String.raw`(잇몸|혀(?!\S*\s*내민\s+(사진\s+)?\S+색\s+옷)|입술)[\s\S]*(하얘|하얗|창백|파래|파랗|보라|퍼렇|노래[요졌]|노랗)`,
  // 피, 까만 변
  String.raw`(^|\s)피(를|가|도)?(\s|$|[.,!?~])|(^|\s)피(를|가)\s*(나|났|흘|섞|토|쏟|보)|(^|\s)피나[요고서]|코피|피똥|혈변|혈뇨|혈토|토혈|출혈|(까만|까만색|검은|검은색|시커먼)\s*(변|똥)(을|이|도)?(\s|$)`,
  String.raw`(변|똥)(이|도)\s*(까매|까맣|시커)`,
  // 배와 구토
  String.raw`배(가|도)?\s*(갑자기\s*)?(빵빵|부풀|부풂|불러\s*오|불룩)|헛구역질[\s\S]*계속|계속[\s\S]*헛구역질|토하려[\s\S]{0,12}(안|못)\s*나|물만\s*(먹|마)[\s\S]*토[하해]`,
  // 소변이 안 나옴
  String.raw`(소변|오줌)(을|이|도)?\s*(아예\s*|전혀\s*|하루\s*종일\s*)?(못|안)\s*(봐|보|봤|눠|누|눴|싸|쌌|나[오와])|쉬(야)?를\s*(못|안)\s*(해|하|했|싸)`,
  // 크게 다침
  String.raw`(차|트럭|버스|오토바이|자전거|킥보드)(에|한테)\s*(치[였이여인]|부딪|깔)|교통사고|추락|에서\s*(굴러\s*|\S+다가?\s*)?떨어졌|(개|강아지|고양이|뱀|멧돼지)(에|한테|에게)\s*물[렸린려]`,
  // 부기, 더위와 추위
  String.raw`벌(에|한테)\s*쏘[였이]|얼굴(이|도)?\s*(갑자기\s*|퉁퉁\s*)?(부었|부어|붓)|열사병|더위(를)?\s*먹|더운\s*차\s*안|차\s*안에\s*갇|저체온|몸이\s*(너무\s*)?차[가갑](?!운\s*날)`,
  // 눈, 감전, 물, 출산
  String.raw`눈(알)?(이)?\s*(튀어\s*나[왔와]|빠졌)|감전|물에\s*빠[졌져]|새끼(가)?\s*(안|못)\s*나[오와]|(항문|엉덩이|똥꼬)에서[\s\S]{0,12}나[오와왔]`,
  // 삼킨 물건, 쥐약
  String.raw`쥐약|삼켰|삼킨|삼켜\s*버|(건전지|배터리|자석|양말|동전|비닐|바늘|이쑤시개|꼬치)(를|을|도)?\s*(통째로\s*)?(먹었|먹은|먹음|먹어\s*버)`,
].join("|"));
const TOXIC = new RegExp([
  // 음식. 강아지 이름 초코와 개껌은 뺀다
  String.raw`초콜릿|초코\s*(과자|쿠키|우유|케이크|파이|빵|아이스|칩|맛)|초코(를)?\s*먹|포도(?!막|당)|머스[캣켓]|양파|대파|쪽파|(^|\s)파를|마늘|자일리톨|(^|[가람던]\s)껌|마카다미아|카페인|커피(?!색)|닭\s*뼈`,
  // 약과 독
  String.raw`사람\s*약|타이레놀|이부프로펜|진통제|수면제|혈압약|담배|꽁초|부동액|백합|락스|세제|소독약|소독제|살충제|농약|소주|막걸리|(^|\s)술[을도]`,
].join("|"));
const EATEN = /먹었|먹은|먹음(?!직)|먹였|먹인|삼켰|삼킨|마셨|마신|핥았|핥은|먹고[\s\S]*토|(먹어|먹여|삼켜|마셔)\s*버[렸린]/;

export const isUrgent = (text: string) => URGENT.test(text) || (TOXIC.test(text) && EATEN.test(text));

/** 말에 나온 상담 주제. 없으면 null */
export const topicOf = (text: string): ConsultTopic | null => consultTopics.find(({ words }) => words.test(text))?.topic ?? null;
