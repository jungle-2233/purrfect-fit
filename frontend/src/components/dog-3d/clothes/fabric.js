// 무늬를 실제 cm로 붙인다. 옷이 커지면 무늬가 늘어나지 않고 옷감이 더 보인다.
import { clamp, mix, smooth } from "./grid.js";

const PLAIN = 0.25; // 그림의 양 끝에서 이만큼은 글자와 큰 그림이 없는 옷감이다(tools/dog-clothes/src/widen.py의 SIDE)
const TRIM_SPARE = 0.5; // 목솔기 시보리 아래의 박음질까지 넣는 여유(cm)
const EDGE = 0.015; // 그림의 맨 끝은 이만큼 빼고 쓴다
const LEAD = 3; // 큰 그림도 이은 천도 없는 옷감은 끝에서 이만큼(cm) 들어온 자리부터 쓴다

/** 0 → w → 0으로 오가는 값. 옷감을 접어 대듯이 이어 붙인다 */
const bounce = (x, w) => w - Math.abs((((x % (2 * w)) + 2 * w) % (2 * w)) - w);

/** 옷 폭의 비율(shape.width). part = 목솔기 0 ~ 밑단 1. 밑단 모서리가 둥글어 좁게 찍힌 것은 둘레가 아니므로 0.9보다 좁게 보지 않는다 */
export function profileOf(width, part) {
  const u = clamp(part, 0, 1) * (width.length - 1),
    k = Math.min(width.length - 2, u | 0);
  return Math.max(mix(width[k], width[k + 1], u - k) / Math.max(...width), smooth(0.6, 0.75, part) * 0.9);
}

/**
 * @param shape item.json의 shape. shape.fabric에 무늬 그림이 실제로 몇 cm인지 적혀 있다(tools/dog-clothes/src/widen.py)
 * @param size 사이즈표 한 줄
 * @param points item.json의 points. neckBand = 사진의 목솔기 바로 아래에 찍힌 시보리의 높이(px)
 * @param relief 누빔(relief.js)
 */
export function makeFabric(shape, size, points = {}, relief = null) {
  const { fabric, hemBand = 0 } = shape,
    { main = 1, plainCm: [plainFrom, plainTo] = [0, fabric.bodyCm] } = fabric, // main = 그림에서 앞판을 뺀 몫
    body = (size.backCm ?? 100) * (1 - hemBand), // 목솔기에서 밑단 띠까지
    // 색이 다른 천을 이은 옷(graded)은 천 조각이 사이즈를 따라 커지고 작아진다.
    // 다른 옷은 작은 옷에 등의 큰 그림이 다 들어가지 않을 때만 줄인다
    scale = fabric.graded ? size.backCm / fabric.backCm : Math.min(1, body / fabric.motifCm);
  const trimCm = points.neckBand
      ? (points.neckBand / (points.bottomCenter - points.neckFront)) * fabric.backCm + TRIM_SPARE
      : 0,
    first = Math.max(trimCm, fabric.bodyCm * EDGE), // 옷감이 시작되는 줄
    // 가슴 앞의 목솔기는 등보다 위에 있어, 옷감을 끝에서부터 쓰면 모자라서 접어 댄 자국이 보인다.
    // 누빈 옷은 한 칸만큼 내려야 그림의 줄이 누빈 줄과 겹친다
    lead = fabric.motifCm || fabric.graded || trimCm || relief?.linesCm ? 0 : (relief?.everyCm ?? LEAD),
    /** 그림에서 목솔기부터 y cm인 줄 */
    picture = (y) =>
      1 - (fabric.seam + ((fabric.end - fabric.seam) * clamp(y, 0, fabric.bodyCm)) / fabric.bodyCm),
    /** 옷감에서 목솔기부터 yCm 내려온 자리. 그림의 옷감이 끝나면 접어 대듯이 이어 붙인다 */
    row = (yCm) => picture(first + bounce(yCm / scale + lead - first, fabric.bodyCm * (1 - EDGE) - first));
  /** 그림은 줄마다 사진 속 옷의 둘레에 맞춰 가로로 펴 놓았다. 그 줄에서 그림의 가로 전체가 실제로 몇 cm인지 */
  const wideAt = (yCm) => {
    const part = yCm / scale / fabric.backCm,
      { neckCm, chestCm } = fabric;
    return (
      (fabric.aroundCm * scale * mix(neckCm, chestCm * profileOf(shape.width, part), smooth(0, 0.34, part))) /
      chestCm
    );
  };
  /** 앞판을 찍은 사진이 있으면 배판은 거기서 읽는다. xCm·hereCm·halfCm는 아래 belly와 같고 part = 목솔기 0 ~ 밑단 1.
   * 배 쪽에서 보므로 왼쪽과 오른쪽이 바뀐다 */
  const { belly } = fabric,
    front =
      belly &&
      ((xCm, part, hereCm, halfCm) => [
        // 옷본이 사진 속 앞판보다 좁은 줄에서는 가운데만 보인다. 넓은 줄에서는 옷본에 맞춰 편다
        clamp(
          0.5 - xCm / 2 / Math.max(hereCm, halfCm * mix(belly.topCm / belly.wideCm, 1, part)),
          EDGE,
          1 - EDGE,
        ) * belly.part,
        1 - mix(belly.from, belly.to, clamp(part, EDGE, 1 - EDGE)),
      ]);
  return {
    scale,
    /** 옆모습 사진을 감은 무늬(tools/dog-clothes의 side_view.py)의 [u, v]. part = 목솔기 0 ~ 밑단 1, turn = 왼쪽 배 가운데 -1 ~ 등 가운데 0 ~ 오른쪽 배 가운데 1 */
    wrap: (part, turn) => [0.5 + turn * 0.499, 1 - mix(fabric.seam, fabric.end, clamp(part, 0.002, 0.998))],
    neckWide: wideAt(0), // 세운 목에 펴지는 사진의 폭(cm)
    neckTrim: (trimCm * scale) / 100, // 목솔기 바로 아래에 찍힌 시보리의 높이(m). 없으면 0
    /** 그 시보리. part = 목솔기 0 ~ 시보리 끝 1 */
    trimRow: (part) => picture(trimCm * part),
    /** 옷본(pattern.js)의 등판에서 등 가운데에서 옆으로 xCm, 목솔기에서 아래로 yCm인 자리의 [u, v] */
    back: (xCm, yCm) => [EDGE + bounce(0.5 - EDGE + xCm / wideAt(yCm), 1 - 2 * EDGE), row(yCm)],
    /** 배판에서 배 가운데에서 옆으로 xCm인 자리의 [u, v]. halfCm = 배판의 가장 넓은 반폭, hereCm = 그 줄의 반폭, part = 목솔기 0 ~ 밑단 1. 글자나 큰 그림이 없는 바깥쪽 옷감에서 읽는다 */
    belly: (xCm, yCm, halfCm, hereCm, part) =>
      front?.(xCm, part, hereCm, halfCm) ?? [
        EDGE + bounce(Math.max(0, xCm + halfCm) / wideAt(yCm), 0.5 - PLAIN / 2),
        row(yCm),
      ],
    /** 배 가운데 0·1, 등 가운데 0.5. side = ±1, share = 등 가운데 0 ~ 배 가운데 1, wide = 이 자리의 옷 둘레(cm) */
    u: (side, share, wide) => clamp(0.5 + (side * share * wide) / 2 / scale / fabric.aroundCm, 0, 1),
    /** 목솔기에서 아래로 잰 길이(cm) */
    v: (down) => fabric.seam + (fabric.end - fabric.seam) * clamp(down / scale / fabric.bodyCm, 0, 1),
    /** 밑단 띠. part = 띠의 시작 0 ~ 끝 1. 사진의 맨 아래는 안감과 배경이 비쳐서 조금 남기고 읽는다 */
    band: (part) => fabric.end + (main - fabric.end) * 0.8 * clamp(part, 0, 1),
    hasBand: fabric.end < main - 1e-3,
    /** 등 가운데에서 옆으로 xCm, 목솔기에서 아래로 yCm인 자리의 [u, v]. 주머니처럼 몸판의 무늬가 이어지는 부품에 쓴다 */
    on(xCm, yCm) {
      return [this.u(Math.sign(xCm), 1, Math.abs(xCm) * 2), 1 - this.v(yCm + lead * scale)];
    },
    /** 글자나 큰 그림이 없는 옷감에서 잘라 낸 조각의 [u, v]. 모자나 치맛단처럼 따로 재단한 부품에 쓴다 */
    piece(xCm, yCm) {
      const across = bounce(xCm / fabric.aroundCm, PLAIN),
        down = plainFrom + bounce(yCm, (plainTo - plainFrom) * 0.95);
      return [
        0.02 + across * 0.92,
        1 - (fabric.seam + (fabric.end - fabric.seam) * clamp(down / fabric.bodyCm, 0.01, 0.99)),
      ];
    },
    /** 사진에 따로 찍힌 조각(소매, 바짓단)의 [u, v]. turn = 다리를 도는 방향(0 = 바깥쪽, 0.25 = 앞쪽), part = 솔기 0 ~ 끝 1. 사진에는 바깥쪽만 보이므로 안쪽은 뒤집어 쓴다. 그런 조각이 없으면 null */
    cut(name, turn, part) {
      const at = fabric.cuts?.[name];
      if (!at) return null;
      const across = 1 - Math.abs((((((turn + 0.75) % 1) + 1) % 1) * 2) - 1);
      return [mix(at[0], at[1], across), 1 - mix(at[2], at[3], clamp(part, 0, 1))];
    },
    /** 사진에서 따로 떼어 둔 조각(모자, 카라)의 [u, v]. across·down = 0 ~ 1. 그런 조각이 없으면 null */
    patch(name, across, down) {
      const at = fabric.cuts?.[name];
      return at ? [mix(at[0], at[1], clamp(across, 0.01, 0.99)), 1 - mix(at[2], at[3], clamp(down, 0.01, 0.99))] : null;
    },
    /** 떼어 둔 조각을 실제 크기로 되풀이해 두르는 자리의 [u, v]. 카라나 프릴처럼 긴 부품에 쓴다 */
    run(name, xCm, yCm) {
      const cm = fabric.cutCm?.[name];
      return cm ? this.patch(name, bounce(xCm / scale, cm[0]) / cm[0], bounce(yCm / scale, cm[1]) / cm[1]) : null;
    },
    /** 목과 밑단 띠에 쓰는 옷감(시보리, 양털 테두리)에서 잘라 낸 조각의 [u, v]. 그런 옷감이 없으면 몸판의 옷감 */
    trim(xCm, yCm) {
      if (fabric.seam < 0.03) return this.piece(xCm, yCm);
      const tall = (fabric.bodyCm * fabric.seam) / (fabric.end - fabric.seam);
      return [
        0.02 + bounce(xCm / fabric.aroundCm, PLAIN) * 0.92,
        1 - (0.04 + 0.86 * (bounce(yCm, tall) / tall)) * fabric.seam,
      ];
    },
    /** 세운 목. part = 목솔기 0 ~ 목 끝 1 */
    collar: (part) => fabric.seam * (1 - clamp(part, 0, 0.98)),
    /** 무늬 그림의 가로 전체와 세로 전체가 몇 cm인지 */
    cm: [fabric.aroundCm * scale, (fabric.bodyCm * scale) / (fabric.end - fabric.seam)],
    /** 사진 속 옷의 치수(cm). 사진의 가로는 줄마다 이 옷의 둘레에 맞춰 펴 놓았다 */
    photo: fabric,
  };
}
