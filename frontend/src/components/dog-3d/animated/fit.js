// 강아지 치수(cm) → 모형의 모양. 서 있는 기본 자세의 점을 치수에 맞는 자리로 옮긴다.
// 좌표: body.glb·fur.bin과 같음(m, 위 +Y, 앞 +Z). 뼈대 움직임은 이 함수를 거친 다음에 적용한다.
//   const fit = fitDog({ neckCm: 22, chestCm: 34, backCm: 26, weightKg: null });
//   셰이더: FIT_GLSL을 넣고 uniforms에 fitUniforms(fit), 몸은 fitPos(position), 털은 fitPos(뿌리) + (점 - 뿌리) * uFit.w
//   뼈: fitPos(fit, 관절위치)

// 재는 자리(기본 몸, 털 없이): 목 = 목 가운데 위쪽, 가슴 = 앞다리 바로 뒤, 등 = 목 시작부터 꼬리 시작까지
export const RINGS={
 neck:[[.0322,.3163,.1418],[.0294,.3186,.139],[.0263,.3207,.1364],[.0227,.3225,.1342],[.0189,.3241,.1322],[.0148,.3255,.1306],[.0105,.3264,.1294],[.006,.3271,.1286],[.0015,.3274,.1282],[-.0031,.3273,.1283],[-.0077,.3269,.1288],[-.0121,.3261,.1298],[-.0163,.325,.1311],[-.0203,.3236,.1329],[-.024,.3219,.135],[-.0274,.3199,.1373],[-.0305,.3178,.14],[-.0331,.3154,.1429],[-.0353,.3129,.146],[-.0372,.3102,.1493],[-.0386,.3075,.1527],[-.0396,.3046,.1561],[-.0403,.3018,.1596],[-.0407,.2989,.1632],[-.0408,.296,.1668],[-.0405,.2931,.1703],[-.04,.2902,.1738],[-.0393,.2874,.1774],[-.0382,.2845,.1808],[-.0369,.2818,.1842],[-.0352,.2791,.1875],[-.0332,.2764,.1908],[-.0309,.274,.1938],[-.0282,.2716,.1967],[-.0252,.2694,.1994],[-.0219,.2674,.2018],[-.0183,.2657,.204],[-.0144,.2641,.206],[-.0103,.2628,.2075],[-.006,.2618,.2087],[-.0015,.2614,.2093],[.0031,.2615,.2092],[.0076,.2621,.2084],[.0118,.2632,.207],[.0158,.2646,.2053],[.0196,.2663,.2033],[.0231,.2681,.201],[.0263,.2702,.1984],[.0292,.2724,.1957],[.0318,.2748,.1927],[.034,.2774,.1896],[.0358,.28,.1863],[.0374,.2828,.183],[.0386,.2856,.1796],[.0396,.2884,.1761],[.0403,.2913,.1726],[.0407,.2941,.169],[.0408,.297,.1655],[.0406,.2999,.1619],[.0401,.3028,.1584],[.0393,.3057,.1549],[.0381,.3085,.1514],[.0366,.3112,.1481],[.0346,.3138,.1449]],
 chest:[[-.0521,.2012,.05],[-.0501,.1957,.05],[-.0477,.1903,.05],[-.0447,.1852,.05],[-.0412,.1804,.05],[-.0373,.176,.05],[-.033,.172,.05],[-.0283,.1683,.05],[-.0234,.1651,.05],[-.0181,.1624,.05],[-.0126,.1603,.05],[-.0069,.1588,.05],[-.001,.1582,.05],[.0048,.1585,.05],[.0106,.1597,.05],[.0162,.1616,.05],[.0216,.1641,.05],[.0266,.1672,.05],[.0314,.1706,.05],[.0358,.1745,.05],[.0399,.1788,.05],[.0435,.1835,.05],[.0467,.1885,.05],[.0493,.1937,.05],[.0514,.1992,.05],[.0531,.2049,.05],[.0544,.2107,.05],[.0552,.2165,.05],[.0556,.2224,.05],[.0555,.2283,.05],[.055,.2342,.05],[.054,.24,.05],[.0526,.2458,.05],[.0506,.2513,.05],[.0481,.2567,.05],[.0451,.2618,.05],[.0416,.2665,.05],[.0377,.2709,.05],[.0334,.275,.05],[.0287,.2786,.05],[.0237,.2816,.05],[.0183,.2841,.05],[.0127,.286,.05],[.0069,.2872,.05],[.001,.2877,.05],[-.0048,.2874,.05],[-.0107,.2865,.05],[-.0164,.2849,.05],[-.0218,.2826,.05],[-.027,.2797,.05],[-.0318,.2763,.05],[-.0362,.2724,.05],[-.0403,.2681,.05],[-.0439,.2635,.05],[-.0471,.2585,.05],[-.0498,.2532,.05],[-.0519,.2477,.05],[-.0536,.2421,.05],[-.0547,.2363,.05],[-.0554,.2304,.05],[-.0556,.2245,.05],[-.0554,.2186,.05],[-.0547,.2127,.05],[-.0536,.2069,.05]],
 back:[[.0,.2791,-.158],[.0,.2809,-.1514],[.0,.284,-.1448],[.0,.2868,-.1382],[.0,.289,-.1315],[.0,.2907,-.1249],[.0,.2919,-.1183],[.0,.2928,-.1117],[.0,.2934,-.1051],[.0,.2936,-.0985],[.0,.2936,-.0918],[.0,.2932,-.0852],[.0,.2927,-.0786],[.0,.292,-.072],[.0,.2911,-.0654],[.0,.2901,-.0588],[.0,.2889,-.0522],[.0,.2878,-.0455],[.0,.2867,-.0389],[.0,.2857,-.0323],[.0,.2848,-.0257],[.0,.284,-.0191],[.0,.2835,-.0125],[.0,.283,-.0058],[.0,.2829,.0008],[.0,.2829,.0074],[.0,.2831,.014],[.0,.2834,.0206],[.0,.2838,.0272],[.0,.2844,.0338],[.0,.2854,.0405],[.0,.2869,.0471],[.0,.2887,.0537],[.0,.2908,.0603],[.0,.2928,.0669],[.0,.295,.0735],[.0,.2974,.0802],[.0,.3,.0868],[.0,.3029,.0934],[.0,.306,.1]]};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// girth = 몸통 굵기, neck = 목 굵기, stretch = 몸통을 늘리는 길이(m), belly = 배와 허리 굵기, scale = 전체 크기
// rise = 목이 길어서 머리가 [위로, 앞으로] 옮겨 가는 거리(m). 목둘레를 재는 자리는 통째로 옮겨 가므로 목둘레는 그대로다
// 아래 FIT_GLSL도 같은 계산을 한다. 하나를 고치면 다른 하나도 똑같이 고친다
export function fitPos(f, p) {
  const [x, y, z] = p, g = f.girth - 1, ax = Math.abs(x);
  const head = ss(0.18, 0.21, z + (y - 0.25) * 0.5);
  // 몸통: 가운데를 기준으로 굵기를 바꾸고, 다리는 굵기를 그대로 둔 채 옆으로만 옮긴다
  const leg = 1 - ss(0.12, 0.17, y), trunk = (1 - ss(0.295, 0.325, y)) * (1 - head);
  let X = x + g * (x * (1 - leg) * trunk + Math.sign(x) * 0.043 * ss(0, 0.02, ax) * leg);
  const yy = clamp(y, 0.15, 0.285); let Y = y + g * ((yy + (0.285 - yy) * head) - 0.232 + 0.082);
  // 배와 허리: 가슴을 재는 자리(z .05)보다 뒤쪽만, 등을 재는 선(y .28)보다 아래만 바꿔서 세 치수는 그대로 둔다
  const thin = Math.min(0, f.belly - 1) * ss(0.045, 0, z) * ss(-0.13, -0.05, z) * (1 - leg) * trunk;
  X += thin * x; Y += thin * Math.min(0, y - 0.28);
  // 살이 찌면 엉덩이까지 넓히고, 잘록한 허리는 더 채우고, 배는 둥글게 아래로 처지게 한다
  const fat = Math.max(0, f.belly - 1);
  X += x * fat * (0.7 * ss(0.11, 0, z) * ss(-0.165, -0.09, z) + 0.8 * ss(0.09, -0.03, z) * ss(-0.15, -0.03, z)) * (1 - leg) * trunk;
  Y -= fat * 0.07 * ss(0.08, -0.03, z) * ss(-0.15, -0.03, z) * ss(0.27, 0.19, y);
  // 몸통 길이
  let Z = z + f.stretch * (ss(-0.085, 0.07, z) - 0.5);
  // 목: 목 방향(비스듬히 위)에 수직으로만 굵기를 바꾼다
  const dy = y - 0.245, dz = z - 0.115, t = (dy * 0.7754 + dz * 0.6314) / 0.09027, v = dz * 0.7754 - dy * 0.6314 - 0.004;
  const w = ss(0.3, 0.72, t) * (1 - ss(0.9, 1.25, t)) * (1 - ss(0.046, 0.056, ax)) * (f.neck - 1);
  X += w * x; Y -= w * v * 0.6314; Z += w * v * 0.7754;
  // 다리 길이(발은 그대로), 주둥이, 머리 크기, 꼬리 길이
  Y += (f.legs - 1) * 0.125 * ss(0.005, 0.16, y);
  Z += (f.muzzle - 1) * 0.07 * ss(0.236, 0.3, z) * ss(0.235, 0.25, y);
  // 늘어진 귀. 목보다 아래까지 내려와도 머리와 같이 옮긴다
  const ear = ss(0.046, 0.056, ax) * ss(0.262, 0.285, y) * ss(0.142, 0.155, z);
  const up = Math.max(ss(0.25, 1, t), ear);
  Y += up * f.rise[0]; Z += up * f.rise[1];
  const hw = Math.max(ss(0.85, 1.2, t), ear) * (f.head - 1);
  X += hw * x; Y += hw * (y - 0.315); Z += hw * (z - 0.165);
  const tw = ss(0.275, 0.3, y) * (1 - ss(-0.155, -0.14, z)) * (f.tail - 1);
  X += tw * x; Y += tw * (y - 0.279); Z += tw * (z + 0.162);
  return [X * f.scale, Y * f.scale, Z * f.scale];
}

export const FIT_GLSL = `
uniform vec4 uFit;  // 몸통 굵기, 목 굵기, 늘리는 길이, 전체 크기
uniform vec4 uFit2; // 다리, 머리, 주둥이, 꼬리
uniform float uBelly; // 배와 허리 굵기
uniform vec2 uRise; // 머리가 옮겨 가는 거리(위로, 앞으로)
vec3 fitPos(vec3 p){
  float g=uFit.x-1.,ax=abs(p.x),head=smoothstep(.18,.21,p.z+(p.y-.25)*.5);
  float leg=1.-smoothstep(.12,.17,p.y),trunk=(1.-smoothstep(.295,.325,p.y))*(1.-head);
  vec3 q=p;
  q.x+=g*(p.x*(1.-leg)*trunk+sign(p.x)*.043*smoothstep(0.,.02,ax)*leg);
  float yy=clamp(p.y,.15,.285);q.y+=g*(yy+(.285-yy)*head-.232+.082);
  float thin=min(0.,uBelly-1.)*(1.-smoothstep(0.,.045,p.z))*smoothstep(-.13,-.05,p.z)*(1.-leg)*trunk,fat=max(0.,uBelly-1.);
  q.x+=thin*p.x;q.y+=thin*min(0.,p.y-.28);
  q.x+=p.x*fat*(.7*(1.-smoothstep(0.,.11,p.z))*smoothstep(-.165,-.09,p.z)+.8*(1.-smoothstep(-.03,.09,p.z))*smoothstep(-.15,-.03,p.z))*(1.-leg)*trunk;
  q.y-=fat*.07*(1.-smoothstep(-.03,.08,p.z))*smoothstep(-.15,-.03,p.z)*(1.-smoothstep(.19,.27,p.y));
  q.z+=uFit.z*(smoothstep(-.085,.07,p.z)-.5);
  float dy=p.y-.245,dz=p.z-.115,t=(dy*.7754+dz*.6314)/.09027,v=dz*.7754-dy*.6314-.004;
  float w=smoothstep(.3,.72,t)*(1.-smoothstep(.9,1.25,t))*(1.-smoothstep(.046,.056,ax))*(uFit.y-1.);
  q.x+=w*p.x;q.y-=w*v*.6314;q.z+=w*v*.7754;
  q.y+=(uFit2.x-1.)*.125*smoothstep(.005,.16,p.y);
  q.z+=(uFit2.z-1.)*.07*smoothstep(.236,.3,p.z)*smoothstep(.235,.25,p.y);
  float ear=smoothstep(.046,.056,ax)*smoothstep(.262,.285,p.y)*smoothstep(.142,.155,p.z);
  q.yz+=max(smoothstep(.25,1.,t),ear)*uRise;
  float hw=max(smoothstep(.85,1.2,t),ear)*(uFit2.y-1.);
  q+=hw*(p-vec3(0.,.315,.165));
  q+=(uFit2.w-1.)*smoothstep(.275,.3,p.y)*(1.-smoothstep(-.155,-.14,p.z))*(p-vec3(0.,.279,-.162));
  return q*uFit.w;
}`;
export const fitUniforms = f => ({ uFit: [f.girth, f.neck, f.stretch, f.scale], uFit2: [f.legs, f.head, f.muzzle, f.tail], uBelly: f.belly, uRise: f.rise });

function pathCm(f, pts, closed) {
  const q = pts.map(p => fitPos(f, p)); let s = 0;
  for (let i = closed ? 0 : 1; i < q.length; i++) { const a = q[i], b = q[(i || q.length) - 1]; s += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  return s * 100;
}
export const measure = f => ({ neckCm: pathCm(f, RINGS.neck, true), chestCm: pathCm(f, RINGS.chest, true), backCm: pathCm(f, RINGS.back, false) });

const PLAIN = { girth: 1, neck: 1, stretch: 0, belly: 1, scale: 1, legs: 1, head: 1, muzzle: 1, tail: 1, rise: [0, 0] };
export const BASE = Object.freeze({ ...measure(PLAIN), weightKg: 6.3 }); // 6.3kg은 실제로 잰 값이 아니라 모형 부피(6.3L)를 물과 같은 무게로 보고 짐작한 값
// 이 범위를 넘으면 모양이 부자연스러워져서 멈춘다(전체 크기로 나눈 비율)
export const LIMIT = { girth: [0.72, 1.45], neck: [0.65, 1.5], back: [0.72, 1.5], legs: [0.55, 1.4], head: [0.75, 1.35], muzzle: [0.4, 1.6], tail: [0.4, 1.4] };
// 몸무게 때문에 배와 허리 굵기를 바꾸는 한계. 1.3보다 굵으면 딱 맞는 옷의 배 쪽 밑단이 찢어진 것처럼 갈라진다
export const BELLY_RANGE = [0.9, 1.3];
// 몸무게가 보통보다 많이 나가면 FRAME배까지는 몸집이 큰 것, FULL배까지는 살이 찐 것, 그보다 더 나가면 다시 몸집이 큰 것으로 본다
const FRAME = 1.12, FULL = 2.2;
const CHEST_FAT = 1.15, LONG = 1.08; // 살 때문에 가슴둘레를 늘려 짐작하는 한계와, 가슴둘레만 알 때 등을 길게 짐작하는 한계

const num = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

// 모르는 칸은 null. 결과의 guessed = 입력이 없어 짐작한 것, off = 모양 한계 때문에 못 맞춘 것
// photo = 사진 비율 { legs, head, muzzle, tail }: 등 길이로 나눈 비율이 기본 모형의 몇 배인지. 보여 주는 데만 쓰고 옷 사이즈 판정에는 쓰지 않는다
// breed = 강아지 파일의 품종 값(dog.js). 모르는 치수는 품종의 보통 크기(breed.cm), 모르는 비율은 품종 비율(breed.ratios)을 쓴다. 목이 긴 품종은 머리를 breed.rise만큼 옮긴다
export function fitDog(input = {}, photo = {}, breed = null) {
  const usual = { ...BASE, ...breed?.cm }, own = breed?.ratios ?? {};
  let n = num(input.neckCm), c = num(input.chestCm), b = num(input.backCm); const w = num(input.weightKg);
  if (n) n /= usual.neckCm; if (c) c /= usual.chestCm; if (b) b /= usual.backCm;
  const guessed = ['legs', 'head', 'muzzle', 'tail'].filter(k => !num(photo[k])); // 사진 비율도 없으면 전체 크기를 따라간다
  const wr = w && w / usual.weightKg; // 몸무게 ∝ 등 길이 × 가슴둘레²
  const known = b && c;
  // 몸무게 가운데 몸집이 큰 몫. 보통 몸무게를 모르는 강아지는 살인지 몸집인지 알 수 없어 모두 몸집으로 본다
  const frame = wr && (breed?.cm ? Math.min(wr, FRAME) * Math.max(1, wr / FULL) : wr);
  if (!b) { guessed.push('backCm'); b = wr && c ? clamp(wr / (c * c), c * 0.8, c * (breed?.cm ? LONG : 1.25)) : c || (wr ? Math.cbrt(frame) : n || 1); }
  if (!c) { guessed.push('chestCm'); c = wr ? clamp(Math.sqrt(wr / (b * b * b)), 0.8, breed?.cm ? CHEST_FAT : 1.25) * b : b; }
  const c0 = guessed.includes('chestCm') ? b : c; // 살로 늘어난 가슴은 머리와 다리를 키우지 않는다
  if (!n) { guessed.push('neckCm'); n = c; }
  const want = { neckCm: n * usual.neckCm, chestCm: c * usual.chestCm, backCm: b * usual.backCm };
  const back = want.backCm / BASE.backCm, f = { ...PLAIN, ...own, rise: breed?.rise ?? PLAIN.rise, scale: Math.sqrt(back * Math.min(c, c0) * usual.chestCm / BASE.chestCm) };
  // 등과 가슴이 같은 강아지의 예상 몸무게보다 무거우면 배를 통통하게, 가벼우면 날씬하게
  if (wr) {
    const over = wr / (b * c * c); // 1보다 크면 몸통 뒤쪽 절반에 살이 붙은 것으로 본다
    f.belly = clamp(over > 1 ? Math.sqrt(2 * over - 1) : Math.sqrt(over), known ? BELLY_RANGE[0] : 1, BELLY_RANGE[1]);
  }
  for (const k of ['legs', 'head', 'muzzle', 'tail']) if (num(photo[k])) f[k] = clamp(photo[k] * back / f.scale, ...LIMIT[k]);
  if (c > c0) f.legs = clamp(f.legs - 0.6 * (c / c0 - 1), ...LIMIT.legs); // 굵어진 몸통이 위로 들리지 않고 아래로 처지게 한다
  const back0 = BASE.backCm / 100;
  for (let i = 0; i < 25; i++) { // 바꾼 몸을 다시 재면서 맞춘다
    const m = measure(f);
    f.girth = clamp(f.girth * want.chestCm / m.chestCm, ...LIMIT.girth);
    f.neck = clamp(f.neck * want.neckCm / m.neckCm, ...LIMIT.neck);
    f.stretch = clamp(f.stretch + (want.backCm - m.backCm) / 100 / f.scale, (LIMIT.back[0] - 1) * back0, (LIMIT.back[1] - 1) * back0);
  }
  const got = measure(f), off = Object.keys(want).filter(k => Math.abs(got[k] - want[k]) > 0.3);
  return { ...f, want, measured: got, guessed, off };
}
