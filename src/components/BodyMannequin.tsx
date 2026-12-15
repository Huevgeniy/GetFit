import React, { useId, useMemo } from 'react';
import {
  BODY_DRAW,
  BodyDimensions,
  BodyPose,
  Point,
  buildSideGeometry,
} from '../lib/bodyModel';
import { MUSCLES, MuscleId } from '../lib/exerciseTechnique';

export interface MannequinEquipment {
  kind: 'barbell' | 'dumbbell' | 'bodyweight';
  weightKg: number;
  anchor: 'hand' | 'shoulder' | 'hip';
}

export type MannequinStation = 'bench' | 'pullup' | 'dips' | 'seated' | null;

export interface MannequinAngleSpec {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  joint: 'hip' | 'knee' | 'ankle' | 'shoulder' | 'elbow';
  a: 'hip' | 'shoulder' | 'elbow' | 'hand' | 'knee' | 'ankle';
  b: 'hip' | 'shoulder' | 'elbow' | 'hand' | 'knee' | 'ankle' | 'toe';
  vertical?: 'up' | 'down';
}

interface BodyMannequinProps {
  pose: BodyPose;
  dimensions: BodyDimensions;
  muscleIntensity?: Partial<Record<MuscleId, number>>;
  angles?: MannequinAngleSpec[];
  equipment?: MannequinEquipment | null;
  station?: MannequinStation;
  className?: string;
}

const SKIN_NEAR = '#ecd2b4';
const SKIN_FAR = '#d8c3ad';
const SKIN_INACTIVE = '#d9b995';
const OUTLINE_NEAR = '#7d5c42';
const OUTLINE_FAR = '#a9927c';
const MUSCLE_STROKE = '#8c5a43';
const PANEL_BG = '#f3eee2';
const FLOOR = '#a69882';
const GRID = '#e4dccb';
const TEXT = '#7b6a54';
const WOOD = '#a98a63';
const WOOD_DARK = '#77624a';
const METAL = '#6f7c86';
const METAL_LIGHT = '#c8d2d9';
const PAD = '#5f6d78';

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });
const mix = (a: Point, b: Point, t: number): Point => add(a, mul(sub(b, a), t));
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (p: Point): Point => {
  const len = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / len, y: p.y / len };
};
const perp = (p: Point): Point => ({ x: -p.y, y: p.x });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const fmt = (p: Point): string => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
const angleDeg = (a: Point, b: Point): number => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ANNOTATION_BOUNDS = { left: 8, top: 10, right: BODY_DRAW.width - 8, bottom: BODY_DRAW.height - 10 };
const LENGTH_NAME_SIZE = 14.2;
const LENGTH_VALUE_SIZE = 16.2;
const ANGLE_FONT_SIZE = 17.2;
const FLOOR_FONT_SIZE = 13.5;
const LABEL_HALO: React.CSSProperties = {
  paintOrder: 'stroke',
  stroke: PANEL_BG,
  strokeWidth: 4.2,
  strokeLinejoin: 'round',
};

const boxFromCenter = (center: Point, w: number, h: number): Box => ({
  x: center.x - w / 2,
  y: center.y - h / 2,
  w,
  h,
});

const estimateTextWidth = (text: string, fontSize: number): number => text.length * fontSize * 0.62;

const clampBoxToBounds = (box: Box): { box: Box; shift: number } => {
  let dx = 0;
  let dy = 0;
  if (box.x < ANNOTATION_BOUNDS.left) dx = ANNOTATION_BOUNDS.left - box.x;
  else if (box.x + box.w > ANNOTATION_BOUNDS.right) dx = ANNOTATION_BOUNDS.right - (box.x + box.w);
  if (box.y < ANNOTATION_BOUNDS.top) dy = ANNOTATION_BOUNDS.top - box.y;
  else if (box.y + box.h > ANNOTATION_BOUNDS.bottom) dy = ANNOTATION_BOUNDS.bottom - (box.y + box.h);
  return { box: { ...box, x: box.x + dx, y: box.y + dy }, shift: Math.hypot(dx, dy) };
};

const boxesOverlap = (a: Box, b: Box, pad = 0): boolean =>
  a.x < b.x + b.w + pad &&
  a.x + a.w + pad > b.x &&
  a.y < b.y + b.h + pad &&
  a.y + a.h + pad > b.y;

const pointRectDistance = (p: Point, box: Box): number => {
  const dx = Math.max(box.x - p.x, 0, p.x - (box.x + box.w));
  const dy = Math.max(box.y - p.y, 0, p.y - (box.y + box.h));
  return Math.hypot(dx, dy);
};

/** Пересекает ли отрезок прямоугольник, расширенный на radius (капсула vs рамка). */
const segmentIntersectsBox = (a: Point, b: Point, box: Box, radius: number): boolean => {
  const minX = box.x - radius;
  const maxX = box.x + box.w + radius;
  const minY = box.y - radius;
  const maxY = box.y + box.h + radius;
  if (
    Math.max(a.x, b.x) < minX ||
    Math.min(a.x, b.x) > maxX ||
    Math.max(a.y, b.y) < minY ||
    Math.min(a.y, b.y) > maxY
  ) {
    return false;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - minX, maxX - a.x, a.y - minY, maxY - a.y];
  for (let i = 0; i < 4; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
};

const segmentFrame = (a: Point, b: Point): { u: Point; n: Point; length: number } => {
  const u = unit(sub(b, a));
  return { u, n: perp(u), length: dist(a, b) };
};

/** Закрытый сглаженный контур (Catmull-Rom → кубические кривые). */
const smoothClosed = (points: Point[]): string => {
  if (points.length < 3) return '';
  const n = points.length;
  let d = `M ${fmt(points[0])}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${fmt(c1)} ${fmt(c2)} ${fmt(p2)}`;
  }
  return `${d} Z`;
};

const ovalPoints = (
  center: Point,
  axisA: Point,
  axisB: Point,
  radiusA: number,
  radiusB: number,
  count = 12,
): Point[] => {
  const pts: Point[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    pts.push(
      add(
        center,
        add(mul(axisA, Math.cos(angle) * radiusA), mul(axisB, Math.sin(angle) * radiusB)),
      ),
    );
  }
  return pts;
};

const limbOutline = (
  a: Point,
  b: Point,
  fullWidth: number,
  profile: Array<[number, number]>,
): string => {
  const { n } = segmentFrame(a, b);
  const half = fullWidth / 2;
  const left: Point[] = [];
  const right: Point[] = [];
  for (const [t, factor] of profile) {
    const center = mix(a, b, t);
    left.push(add(center, mul(n, half * factor)));
    right.push(add(center, mul(n, -half * factor)));
  }
  return smoothClosed([...left, ...right.reverse()]);
};

const bandOutline = (
  a: Point,
  b: Point,
  normal: Point,
  halfBase: number,
  from: number,
  to: number,
  offset: number,
  width: number,
): string => {
  const samples: Array<[number, number]> = [
    [from, 0.5],
    [from + (to - from) * 0.14, 0.88],
    [from + (to - from) * 0.32, 1],
    [from + (to - from) * 0.5, 1],
    [from + (to - from) * 0.68, 0.96],
    [from + (to - from) * 0.84, 0.82],
    [to, 0.44],
  ];
  const centerOffset = offset * halfBase;
  const halfThickness = Math.max(2.2, width * halfBase * 0.55);
  const top: Point[] = [];
  const bottom: Point[] = [];
  for (const [t, taper] of samples) {
    const center = add(mix(a, b, t), mul(normal, centerOffset));
    top.push(add(center, mul(normal, halfThickness * taper)));
    bottom.push(add(center, mul(normal, -halfThickness * taper)));
  }
  return smoothClosed([...top, ...bottom.reverse()]);
};

interface HeatStop {
  at: number;
  rgb: [number, number, number];
}

const HEAT_STOPS: HeatStop[] = [
  { at: 0, rgb: [86, 158, 92] },
  { at: 36, rgb: [214, 176, 66] },
  { at: 66, rgb: [226, 121, 52] },
  { at: 100, rgb: [201, 66, 50] },
];

const heatColor = (value: number): string => {
  const v = clamp(value, 0, 100);
  let a = HEAT_STOPS[0];
  let b = HEAT_STOPS[HEAT_STOPS.length - 1];
  for (let i = 0; i < HEAT_STOPS.length - 1; i += 1) {
    if (v >= HEAT_STOPS[i].at && v <= HEAT_STOPS[i + 1].at) {
      a = HEAT_STOPS[i];
      b = HEAT_STOPS[i + 1];
      break;
    }
  }
  const span = b.at - a.at || 1;
  const t = clamp01((v - a.at) / span);
  const r = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t);
  const g = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t);
  const bl = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t);
  return `rgb(${r} ${g} ${bl})`;
};

const statusColor = (value: number, min: number, max: number): string => {
  const span = Math.max(1, max - min);
  if (value < min || value > max) return '#b91c1c';
  if (value - min < span * 0.12 || max - value < span * 0.12) return '#b45309';
  return '#15803d';
};

const LIMB_PROFILES: Record<'thigh' | 'shin' | 'upperArm' | 'forearm', Array<[number, number]>> = {
  thigh: [
    [0, 0.8],
    [0.16, 0.96],
    [0.4, 1],
    [0.64, 0.9],
    [0.84, 0.74],
    [1, 0.6],
  ],
  shin: [
    [0, 0.66],
    [0.14, 0.84],
    [0.34, 1],
    [0.56, 0.9],
    [0.8, 0.66],
    [1, 0.48],
  ],
  upperArm: [
    [0, 0.82],
    [0.2, 0.98],
    [0.45, 1],
    [0.72, 0.86],
    [1, 0.7],
  ],
  forearm: [
    [0, 0.66],
    [0.2, 0.9],
    [0.44, 1],
    [0.72, 0.8],
    [1, 0.54],
  ],
};

export const BodyMannequin: React.FC<BodyMannequinProps> = ({
  pose,
  dimensions,
  muscleIntensity = {},
  angles = [],
  equipment,
  station,
  className,
}) => {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const geo = useMemo(() => buildSideGeometry(pose.side, dimensions), [pose.side, dimensions]);
  const scale = dimensions.scale;

  const widths = useMemo(
    () => ({
      thigh: Math.max(14, dimensions.thighWidthCm * scale),
      calf: Math.max(11, dimensions.calfWidthCm * scale),
      upperArm: Math.max(11, dimensions.upperArmWidthCm * scale),
      forearm: Math.max(9, dimensions.forearmWidthCm * scale),
      torsoHalf: Math.max(18, dimensions.chestDepthCm * scale * 0.42),
      neck: Math.max(8, dimensions.neckWidthCm * scale * 0.5),
      headHalfW: geo.headRadius * 0.72,
      headHalfH: geo.headRadius,
      footLength: dimensions.footLengthCm * scale,
      footHeight: geo.footHeight,
    }),
    [dimensions, scale, geo.headRadius, geo.footHeight],
  );

  const heat = useMemo(() => {
    const palette: Partial<Record<MuscleId, string>> = {};
    (Object.keys(MUSCLES) as MuscleId[]).forEach((id) => {
      palette[id] = heatColor(muscleIntensity[id] ?? 0);
    });
    return palette;
  }, [muscleIntensity]);

  const torsoFrame = useMemo(() => segmentFrame(geo.hip, geo.shoulder), [geo.hip, geo.shoulder]);
  const armFrame = useMemo(() => segmentFrame(geo.shoulder, geo.elbow), [geo.shoulder, geo.elbow]);
  const forearmFrame = useMemo(() => segmentFrame(geo.elbow, geo.hand), [geo.elbow, geo.hand]);
  const thighFrame = useMemo(() => segmentFrame(geo.hip, geo.knee), [geo.hip, geo.knee]);
  const shinFrame = useMemo(() => segmentFrame(geo.knee, geo.ankle), [geo.knee, geo.ankle]);

  const torsoPoint = (t: number, offset: number): Point =>
    add(mix(geo.hip, geo.shoulder, t), mul(torsoFrame.n, offset * widths.torsoHalf));

  const torsoSilhouette = useMemo(() => {
    const samples: Array<[number, number]> = [
      [0.01, 0.5],
      [0.1, 0.62],
      [0.25, 0.66],
      [0.42, 0.62],
      [0.56, 0.82],
      [0.7, 0.98],
      [0.84, 0.94],
      [0.94, 0.6],
      [1.0, 0.3],
      [1.05, 0.0],
      [0.97, -0.42],
      [0.86, -0.8],
      [0.7, -0.84],
      [0.52, -0.66],
      [0.34, -0.62],
      [0.18, -0.76],
      [0.06, -0.9],
      [0.015, -0.56],
      [-0.045, -0.02],
    ];
    return smoothClosed(samples.map(([t, v]) => torsoPoint(t, v)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.hip, geo.shoulder, torsoFrame.n, widths.torsoHalf]);

  const neckAndHead = useMemo(() => {
    const headDir = unit(sub(geo.head, geo.shoulder));
    const headUp = headDir;
    const headFront = perp(headUp);
    const neckBase = mix(geo.shoulder, geo.head, 0.1);
    const neckTop = mix(geo.shoulder, geo.head, 0.62);
    const neckLeft = add(neckBase, mul(torsoFrame.n, widths.neck));
    const neckRight = add(neckBase, mul(torsoFrame.n, -widths.neck * 0.9));
    const neckTopLeft = add(neckTop, mul(headFront, -widths.neck * 0.7));
    const neckTopRight = add(neckTop, mul(headFront, widths.neck * 0.7));
    const neck = smoothClosed([neckLeft, neckTopLeft, neckTopRight, neckRight]);

    const shape: Array<[number, number]> = [
      [0.08, 0.96],
      [0.52, 0.8],
      [0.78, 0.48],
      [0.86, 0.16],
      [0.92, 0.0],
      [0.8, -0.2],
      [0.68, -0.34],
      [0.56, -0.62],
      [0.5, -0.74],
      [0.16, -0.92],
      [-0.08, -0.88],
      [-0.42, -0.72],
      [-0.72, -0.38],
      [-0.82, -0.02],
      [-0.76, 0.42],
      [-0.48, 0.78],
      [-0.18, 0.92],
    ];
    const headCenter = geo.head;
    const headPts = shape.map(([front, up]) =>
      add(
        headCenter,
        add(
          mul(headFront, front * widths.headHalfW),
          mul(headUp, up * widths.headHalfH),
        ),
      ),
    );
    const head = smoothClosed(headPts);
    const earCenter = add(
      headCenter,
      add(mul(headFront, -0.08 * widths.headHalfW), mul(headUp, 0.0)),
    );
    const ear = smoothClosed(
      ovalPoints(
        earCenter,
        mul(headFront, -1),
        headUp,
        widths.headHalfW * 0.17,
        widths.headHalfH * 0.24,
        8,
      ),
    );
    const hairCenter = add(
      headCenter,
      add(mul(headFront, -0.16 * widths.headHalfW), mul(headUp, 0.38 * widths.headHalfH)),
    );
    const hair = smoothClosed(
      ovalPoints(
        hairCenter,
        headUp,
        headFront,
        widths.headHalfH * 0.38,
        widths.headHalfW * 0.55,
        10,
      ),
    );
    const browA = add(headCenter, add(mul(headFront, 0.32 * widths.headHalfW), mul(headUp, 0.26 * widths.headHalfH)));
    const browB = add(headCenter, add(mul(headFront, 0.6 * widths.headHalfW), mul(headUp, 0.24 * widths.headHalfH)));
    return { neck, head, ear, hair, browA, browB };
  }, [geo.head, geo.shoulder, torsoFrame.n, widths, torsoFrame]);

  const footShape = (ankle: Point, toe: Point, heel: Point, far = false): string => {
    const d = unit(sub(toe, heel));
    let up = perp(d);
    const mid = mix(heel, toe, 0.5);
    if (dot(up, sub(ankle, mid)) < 0) up = mul(up, -1);
    const h = widths.footHeight;
    const feather = far ? 0.92 : 1;
    const pts: Point[] = [
      add(heel, mul(up, -h * 0.86 * feather)),
      add(heel, mul(d, -widths.footLength * 0.02)),
      add(mix(heel, ankle, 0.55), mul(up, h * 0.55)),
      add(ankle, mul(up, h * 0.22)),
      add(mix(ankle, toe, 0.45), mul(up, h * 0.08)),
      add(toe, mul(up, h * 0.1)),
      add(toe, mul(d, widths.footLength * 0.015)),
      add(toe, mul(up, -h * 0.2 * feather)),
      add(mix(heel, toe, 0.45), mul(up, -h * 0.98 * feather)),
    ];
    return smoothClosed(pts);
  };

  const handShape = useMemo(() => {
    const center = add(geo.hand, mul(forearmFrame.u, widths.forearm * 0.34));
    return smoothClosed(
      ovalPoints(
        center,
        forearmFrame.u,
        forearmFrame.n,
        widths.forearm * 0.6,
        widths.forearm * 0.42,
        10,
      ),
    );
  }, [geo.hand, forearmFrame.u, forearmFrame.n, widths.forearm]);

  const limbPaths = useMemo(
    () => ({
      thighNear: limbOutline(geo.hip, geo.knee, widths.thigh, LIMB_PROFILES.thigh),
      shinNear: limbOutline(geo.knee, geo.ankle, widths.calf, LIMB_PROFILES.shin),
      thighFar: limbOutline(geo.hip, geo.farKnee, widths.thigh * 0.9, LIMB_PROFILES.thigh),
      shinFar: limbOutline(geo.farKnee, geo.farAnkle, widths.calf * 0.9, LIMB_PROFILES.shin),
      upperArm: limbOutline(geo.shoulder, geo.elbow, widths.upperArm, LIMB_PROFILES.upperArm),
      forearm: limbOutline(geo.elbow, geo.hand, widths.forearm, LIMB_PROFILES.forearm),
    }),
    [geo, widths],
  );

  const footPaths = useMemo(
    () => ({
      near: footShape(geo.ankle, geo.toe, geo.heel),
      far: footShape(geo.farAnkle, geo.farToe, geo.farHeel, true),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geo.ankle, geo.toe, geo.heel, geo.farAnkle, geo.farToe, geo.farHeel, widths.footHeight, widths.footLength],
  );

  const muscleGeometry = useMemo(() => {
    const shapes: Partial<Record<MuscleId, string>> = {};
    (Object.keys(MUSCLES) as MuscleId[]).forEach((id) => {
      const meta = MUSCLES[id];
      const side = meta.side;
      if (!side) return;
      const { segment, offset, width, from, to } = side;
      if (segment === 'glute') {
        const grow = Math.min(1.2, width);
        const center = torsoPoint(0.045, -0.46);
        shapes[id] = smoothClosed(
          ovalPoints(
            center,
            torsoFrame.u,
            torsoFrame.n,
            widths.torsoHalf * 0.76 * grow,
            widths.torsoHalf * 0.58 * grow,
            12,
          ),
        );
        return;
      }
      if (segment === 'shoulder') {
        const center = add(
          mix(geo.shoulder, geo.elbow, 0.04),
          mul(armFrame.n, offset * (widths.upperArm / 2) * 1.05),
        );
        const ru = widths.upperArm * (0.31 + clamp(width, 0.3, 0.8) * 0.3);
        const rv = widths.upperArm * (0.2 + clamp(width, 0.3, 0.8) * 0.34);
        shapes[id] = smoothClosed(ovalPoints(center, armFrame.u, armFrame.n, ru, rv, 10));
        return;
      }
      if (segment === 'hip') {
        const grow = Math.min(1.1, 0.55 + width);
        const center = add(
          mix(geo.hip, geo.knee, 0.07),
          mul(thighFrame.n, offset * (widths.thigh / 2)),
        );
        shapes[id] = smoothClosed(
          ovalPoints(
            center,
            thighFrame.u,
            thighFrame.n,
            (widths.thigh / 2) * 0.52 * grow,
            (widths.thigh / 2) * 0.34 * grow,
            10,
          ),
        );
        return;
      }
      if (segment === 'torso') {
        shapes[id] = bandOutline(
          geo.hip,
          geo.shoulder,
          torsoFrame.n,
          widths.torsoHalf,
          from ?? 0.2,
          to ?? 0.8,
          offset,
          width,
        );
        return;
      }
      if (segment === 'thigh') {
        shapes[id] = bandOutline(
          geo.hip,
          geo.knee,
          thighFrame.n,
          widths.thigh / 2,
          from ?? 0.2,
          to ?? 0.8,
          offset,
          width,
        );
        return;
      }
      if (segment === 'shin') {
        shapes[id] = bandOutline(
          geo.knee,
          geo.ankle,
          shinFrame.n,
          widths.calf / 2,
          from ?? 0.2,
          to ?? 0.8,
          offset,
          width,
        );
        return;
      }
      if (segment === 'upperArm') {
        shapes[id] = bandOutline(
          geo.shoulder,
          geo.elbow,
          armFrame.n,
          widths.upperArm / 2,
          from ?? 0.2,
          to ?? 0.8,
          offset,
          width,
        );
        return;
      }
      shapes[id] = bandOutline(
        geo.elbow,
        geo.hand,
        forearmFrame.n,
        widths.forearm / 2,
        from ?? 0.2,
        to ?? 0.8,
        offset,
        width,
      );
    });
    return shapes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    geo.hip,
    geo.shoulder,
    geo.knee,
    geo.ankle,
    geo.elbow,
    geo.hand,
    torsoFrame,
    armFrame,
    forearmFrame,
    thighFrame,
    shinFrame,
    widths,
  ]);

  const equipmentAnchorPoint =
    equipment?.anchor === 'hip' ? geo.hip : equipment?.anchor === 'shoulder' ? geo.shoulder : geo.hand;

  const stationExtent = useMemo(() => {
    if (!station) return null;
    if (station === 'bench') {
      const padLeft = Math.min(geo.shoulder.x, geo.hip.x, geo.head.x) - 44;
      const padRight = Math.max(geo.hip.x, geo.shoulder.x) + 42;
      const top = Math.min(geo.hand.y - 20, geo.shoulder.y - 30);
      return { left: padLeft, right: padRight, top, bottom: BODY_DRAW.soleY };
    }
    if (station === 'seated') {
      return {
        left: geo.hip.x - 40,
        right: geo.hip.x + 92,
        top: Math.min(geo.hip.y - 10, geo.shoulder.y - 18),
        bottom: BODY_DRAW.soleY,
      };
    }
    const halfWidth = station === 'pullup' ? 76 : 58;
    return {
      left: geo.hand.x - halfWidth,
      right: geo.hand.x + halfWidth,
      top: geo.hand.y - 14,
      bottom: BODY_DRAW.soleY,
    };
  }, [station, geo]);

  const equipmentExtent = useMemo(() => {
    if (!equipment || equipment.kind === 'bodyweight') return null;
    const anchor = equipmentAnchorPoint;
    if (equipment.kind === 'barbell') {
      return {
        left: anchor.x - 48,
        right: anchor.x + 26,
        top: anchor.y - 26,
        bottom: anchor.y + 26,
      };
    }
    return { left: anchor.x - 20, right: anchor.x + 20, top: anchor.y - 20, bottom: anchor.y + 20 };
  }, [equipment, equipmentAnchorPoint]);

  const fit = useMemo(() => {
    const points: Point[] = [
      geo.hip,
      geo.shoulder,
      geo.head,
      geo.elbow,
      geo.hand,
      geo.knee,
      geo.ankle,
      geo.toe,
      geo.heel,
      geo.farKnee,
      geo.farAnkle,
      geo.farToe,
      geo.farHeel,
    ];
    const r = geo.headRadius;
    points.push({ x: geo.head.x - r, y: geo.head.y - r }, { x: geo.head.x + r, y: geo.head.y + r });
    let minX = Math.min(...points.map((p) => p.x)) - 14;
    let maxX = Math.max(...points.map((p) => p.x)) + 14;
    let minY = Math.min(...points.map((p) => p.y)) - 14;
    let maxY = Math.max(...points.map((p) => p.y)) + 14;
    for (const extent of [stationExtent, equipmentExtent]) {
      if (!extent) continue;
      minX = Math.min(minX, extent.left);
      maxX = Math.max(maxX, extent.right);
      minY = Math.min(minY, extent.top);
      maxY = Math.max(maxY, extent.bottom);
    }
    // Если поза у пола или на станции — обязательно показываем пол целиком.
    const nearFloor =
      Math.max(geo.ankle.y, geo.farAnkle.y, geo.toe.y, geo.farToe.y) > BODY_DRAW.soleY - 32 ||
      station === 'bench' ||
      station === 'seated' ||
      station === 'pullup' ||
      station === 'dips';
    if (nearFloor) maxY = Math.max(maxY, BODY_DRAW.soleY + 2);
    const safe = { left: 12, right: BODY_DRAW.width - 12, top: 26, bottom: BODY_DRAW.height - 20 };
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    let factor = Math.min(1.04, (safe.right - safe.left) / width, (safe.bottom - safe.top) / height);
    if (!Number.isFinite(factor) || factor <= 0) factor = 1;
    const tx = (safe.left + safe.right) / 2 - ((minX + maxX) / 2) * factor;
    const ty = (safe.top + safe.bottom) / 2 - ((minY + maxY) / 2) * factor;
    const floorScreenY = BODY_DRAW.soleY * factor + ty;
    return { factor, tx, ty, floorScreenY, showFloor: floorScreenY > 10 && floorScreenY < BODY_DRAW.height - 8 };
  }, [geo, station, stationExtent, equipmentExtent]);

  const pointMap: Record<string, Point> = {
    hip: geo.hip,
    shoulder: geo.shoulder,
    elbow: geo.elbow,
    hand: geo.hand,
    knee: geo.knee,
    ankle: geo.ankle,
    toe: geo.toe,
  };

  const arcVectors = (spec: MannequinAngleSpec): { center: Point; a: Point; b: Point } | null => {
    const center = pointMap[spec.joint];
    if (!center) return null;
    let a = pointMap[spec.a];
    const b =
      spec.vertical === 'up'
        ? add(center, { x: 0, y: -30 })
        : spec.vertical === 'down'
          ? add(center, { x: 0, y: 30 })
          : pointMap[spec.b];
    if (!a || !b) return null;
    if (spec.joint === 'knee' && spec.a === 'hip') {
      a = add(center, mul(unit(sub(center, pointMap.hip)), 30));
    }
    if (spec.joint === 'elbow' && spec.a === 'shoulder') {
      a = add(center, mul(unit(sub(center, pointMap.shoulder)), 30));
    }
    return { center, a, b };
  };

  interface ArcInfo {
    center: Point;
    start: number;
    delta: number;
  }

  const arcInfo = (spec: MannequinAngleSpec): ArcInfo | null => {
    const vectors = arcVectors(spec);
    if (!vectors) return null;
    const { center, a, b } = vectors;
    const start = angleDeg(center, a);
    const end = angleDeg(center, b);
    const delta = ((end - start) % 360 + 540) % 360 - 180;
    return { center, start, delta };
  };

  /* Подписи длин, углов и пола живут в экранных координатах viewBox:
     так шрифт не сжимается вместе с фигурой, а рамки можно клампить и разводить. */
  const toScreen = (p: Point): Point => ({ x: p.x * fit.factor + fit.tx, y: p.y * fit.factor + fit.ty });

  const bodyCapsules = [
    { a: geo.hip, b: geo.shoulder, r: widths.torsoHalf * 0.98 },
    { a: geo.shoulder, b: geo.head, r: widths.neck * 0.9 },
    { a: geo.hip, b: geo.knee, r: widths.thigh / 2 },
    { a: geo.knee, b: geo.ankle, r: widths.calf / 2 },
    { a: geo.heel, b: geo.toe, r: widths.footHeight * 0.62 },
    { a: geo.hip, b: geo.farKnee, r: (widths.thigh * 0.9) / 2 },
    { a: geo.farKnee, b: geo.farAnkle, r: (widths.calf * 0.9) / 2 },
    { a: geo.farHeel, b: geo.farToe, r: widths.footHeight * 0.58 },
    { a: geo.shoulder, b: geo.elbow, r: widths.upperArm / 2 },
    { a: geo.elbow, b: geo.hand, r: widths.forearm / 2 },
  ].map((item) => ({
    a: toScreen(item.a),
    b: toScreen(item.b),
    r: item.r * fit.factor,
  }));

  const bodyCircles = [
    { c: geo.head, r: geo.headRadius * 1.04 },
    { c: geo.hand, r: widths.forearm * 0.52 },
    { c: torsoPoint(0.04, -0.42), r: widths.torsoHalf * 0.64 },
  ].map((item) => ({ c: toScreen(item.c), r: item.r * fit.factor }));

  const bodyHits = (box: Box): number => {
    let hits = 0;
    for (const item of bodyCapsules) {
      if (segmentIntersectsBox(item.a, item.b, box, item.r)) hits += 1;
    }
    for (const item of bodyCircles) {
      if (pointRectDistance(item.c, box) < item.r) hits += 1;
    }
    return hits;
  };

  const placedBoxes: Box[] = [];

  const floorCrossPenalty = (box: Box): number =>
    fit.showFloor && box.y < fit.floorScreenY - 1 && box.y + box.h > fit.floorScreenY + 1 ? 1 : 0;

  let floorLayout: { x: number; y: number; anchor: 'start' | 'end'; box: Box } | null = null;
  if (fit.showFloor) {
    const floorW = estimateTextWidth('пол', FLOOR_FONT_SIZE) + 2;
    const floorH = FLOOR_FONT_SIZE * 1.25;
    const floorCandidates: Array<{ x: number; y: number; anchor: 'start' | 'end' }> = [
      { x: 12, y: fit.floorScreenY + 17, anchor: 'start' },
      { x: BODY_DRAW.width - 12, y: fit.floorScreenY + 17, anchor: 'end' },
      { x: 12, y: fit.floorScreenY - 6.5, anchor: 'start' },
      { x: BODY_DRAW.width - 12, y: fit.floorScreenY - 6.5, anchor: 'end' },
    ];
    let bestFloor: { box: Box; anchor: 'start' | 'end'; score: number } | null = null;
    floorCandidates.forEach((candidate, rank) => {
      const rawBox: Box = {
        x: candidate.anchor === 'start' ? candidate.x - 1 : candidate.x - floorW + 1,
        y: candidate.y - FLOOR_FONT_SIZE * 0.9,
        w: floorW,
        h: floorH,
      };
      const clamped = clampBoxToBounds(rawBox);
      const score = clamped.shift * 60 + bodyHits(clamped.box) * 300 + rank;
      if (!bestFloor || score < bestFloor.score) {
        bestFloor = { box: clamped.box, anchor: candidate.anchor, score };
      }
    });
    if (bestFloor) {
      const chosen = bestFloor as { box: Box; anchor: 'start' | 'end'; score: number };
      placedBoxes.push(chosen.box);
      floorLayout = {
        x: chosen.anchor === 'start' ? chosen.box.x + 1 : chosen.box.x + chosen.box.w - 1,
        y: chosen.box.y + FLOOR_FONT_SIZE * 0.9,
        anchor: chosen.anchor,
        box: chosen.box,
      };
    }
  }

  const arcScreenPath = (info: ArcInfo): string => {
    const radius = 22 * fit.factor;
    const center = toScreen(info.center);
    const start = (info.start * Math.PI) / 180;
    const end = ((info.start + info.delta) * Math.PI) / 180;
    const x1 = center.x + Math.cos(start) * radius;
    const y1 = center.y + Math.sin(start) * radius;
    const x2 = center.x + Math.cos(end) * radius;
    const y2 = center.y + Math.sin(end) * radius;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 0 ${
      info.delta >= 0 ? 1 : 0
    } ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const angleLayouts = angles
    .map((spec) => {
      const info = arcInfo(spec);
      if (!info) return null;
      const center = toScreen(info.center);
      const midRad = ((info.start + info.delta / 2) * Math.PI) / 180;
      const text = `${Math.round(spec.value)}°`;
      const w = estimateTextWidth(text, ANGLE_FONT_SIZE) + 4;
      const h = 21;
      const baseRadius = 22 * fit.factor + 15;
      const shifts = [0, 16, -16, 34, -34, 56, -56, 82, -82, 110, -110, 140, -140, 180];
      const radiusSteps = [0, 10, 22, 36, 52];
      let best = {
        cx: center.x,
        cy: center.y,
        box: boxFromCenter(center, w, h),
        score: Infinity,
      };
      for (const shift of shifts) {
        for (let ri = 0; ri < radiusSteps.length; ri += 1) {
          const theta = midRad + (shift * Math.PI) / 180;
          const radius = baseRadius + radiusSteps[ri];
          const raw = boxFromCenter(
            { x: center.x + Math.cos(theta) * radius, y: center.y + Math.sin(theta) * radius },
            w,
            h,
          );
          const clamped = clampBoxToBounds(raw);
          const box = clamped.box;
          const placedHits = placedBoxes.filter((other) => boxesOverlap(box, other, 2)).length;
          const score =
            clamped.shift * 6 +
            bodyHits(box) * 2000 +
            placedHits * 2500 +
            floorCrossPenalty(box) * 350 +
            Math.abs(shift) * 0.8 +
            ri * 8;
          if (score < best.score) {
            best = { cx: box.x + box.w / 2, cy: box.y + box.h / 2, box, score };
          }
        }
      }
      placedBoxes.push(best.box);
      return {
        spec,
        info,
        text,
        color: statusColor(spec.value, spec.min, spec.max),
        cx: best.cx,
        cy: best.cy,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const lengthSegments = [
    {
      key: 'torso',
      name: 'корпус',
      valueText: `${Math.round(dimensions.torsoLengthCm)} см`,
      a: geo.hip,
      b: geo.shoulder,
      normal: torsoFrame.n,
      radius: widths.torsoHalf * 0.98,
      tValues: [0.34, 0.44, 0.54, 0.64, 0.74, 0.24],
    },
    {
      key: 'thigh',
      name: 'бедро',
      valueText: `${Math.round(dimensions.thighLengthCm)} см`,
      a: geo.hip,
      b: geo.knee,
      normal: thighFrame.n,
      radius: widths.thigh / 2,
      tValues: [0.28, 0.4, 0.5, 0.6, 0.72],
    },
    {
      key: 'shin',
      name: 'голень',
      valueText: `${Math.round(dimensions.shinLengthCm)} см`,
      a: geo.knee,
      b: geo.ankle,
      normal: shinFrame.n,
      radius: widths.calf / 2,
      tValues: [0.28, 0.4, 0.5, 0.6, 0.72],
    },
  ];

  const lengthLayouts = lengthSegments.map((segment) => {
    const aScreen = toScreen(segment.a);
    const bScreen = toScreen(segment.b);
    const normal = unit(segment.normal);
    const w =
      Math.max(
        estimateTextWidth(segment.name, LENGTH_NAME_SIZE),
        estimateTextWidth(segment.valueText, LENGTH_VALUE_SIZE),
      ) + 4;
    const h = 32;
    const radius = segment.radius * fit.factor;
    const extras = [0, 8, 16, 27, 40, 55, 72];
    const sides: Array<1 | -1> = [1, -1];
    let best = { box: boxFromCenter(aScreen, w, h), score: Infinity };
    for (const t of segment.tValues) {
      const onSegment = mix(aScreen, bScreen, t);
      const support = Math.abs(normal.x) * (w / 2) + Math.abs(normal.y) * (h / 2);
      for (const side of sides) {
        for (let ei = 0; ei < extras.length; ei += 1) {
          const extra = extras[ei];
          const distance = radius + support + 5 + extra;
          const raw = boxFromCenter(
            {
              x: onSegment.x + normal.x * side * distance,
              y: onSegment.y + normal.y * side * distance,
            },
            w,
            h,
          );
          const clamped = clampBoxToBounds(raw);
          const box = clamped.box;
          const placedHits = placedBoxes.filter((other) => boxesOverlap(box, other, 2)).length;
          const score =
            clamped.shift * 6 +
            bodyHits(box) * 2400 +
            placedHits * 3000 +
            floorCrossPenalty(box) * 500 +
            extra * 0.7 +
            Math.abs(t - 0.5) * 40 +
            ei * 2;
          if (score < best.score) {
            best = { box, score };
          }
        }
      }
    }
    placedBoxes.push(best.box);
    return {
      key: segment.key,
      name: segment.name,
      valueText: segment.valueText,
      cx: best.box.x + best.box.w / 2,
      top: best.box.y,
    };
  });

  const drawStation = () => {
    if (!station) return null;
    if (station === 'bench') {
      const padLeft = Math.min(geo.shoulder.x, geo.hip.x, geo.head.x) - 34;
      const padRight = Math.max(geo.hip.x, geo.shoulder.x) + 38;
      const supportY = Math.max(geo.shoulder.y, geo.hip.y) + widths.torsoHalf * 0.85;
      const padY = Math.min(supportY, BODY_DRAW.soleY - 20);
      return (
        <g data-layer="station" opacity={0.92}>
          <line x1={padLeft} y1={padY} x2={padRight} y2={padY} stroke={WOOD_DARK} strokeWidth={8} strokeLinecap="round" />
          <line x1={padLeft + 5} y1={padY - 2.5} x2={padRight - 5} y2={padY - 2.5} stroke={PAD} strokeWidth={4.5} strokeLinecap="round" />
          <line x1={padLeft + 18} y1={padY + 4} x2={padLeft + 8} y2={BODY_DRAW.soleY} stroke={WOOD_DARK} strokeWidth={3.4} strokeLinecap="round" />
          <line x1={padRight - 18} y1={padY + 4} x2={padRight - 8} y2={BODY_DRAW.soleY} stroke={WOOD_DARK} strokeWidth={3.4} strokeLinecap="round" />
          <line x1={padLeft + 10} y1={BODY_DRAW.soleY - 2} x2={padLeft + 44} y2={BODY_DRAW.soleY - 2} stroke={WOOD} strokeWidth={2.4} strokeLinecap="round" />
          <line x1={padRight - 46} y1={BODY_DRAW.soleY - 2} x2={padRight - 12} y2={BODY_DRAW.soleY - 2} stroke={WOOD} strokeWidth={2.4} strokeLinecap="round" />
        </g>
      );
    }
    if (station === 'seated') {
      const seatY = Math.min(geo.hip.y + widths.thigh * 0.42, BODY_DRAW.soleY - 18);
      const seatLeft = geo.hip.x - 36;
      const seatRight = geo.hip.x + Math.max(58, widths.thigh * 1.15);
      return (
        <g data-layer="station" opacity={0.92}>
          <line x1={seatRight - 4} y1={seatY} x2={seatRight - 4} y2={seatY - 74} stroke={WOOD_DARK} strokeWidth={3.2} strokeLinecap="round" />
          <line x1={seatRight - 8} y1={seatY - 70} x2={seatRight - 20} y2={seatY - 48} stroke={WOOD_DARK} strokeWidth={3.2} strokeLinecap="round" />
          <line x1={seatLeft} y1={seatY} x2={seatRight} y2={seatY} stroke={WOOD_DARK} strokeWidth={7} strokeLinecap="round" />
          <line x1={seatLeft + 4} y1={seatY - 2.5} x2={seatRight - 4} y2={seatY - 2.5} stroke={PAD} strokeWidth={4} strokeLinecap="round" />
          <line x1={seatLeft + 10} y1={seatY + 4} x2={seatLeft + 4} y2={BODY_DRAW.soleY} stroke={WOOD_DARK} strokeWidth={3.2} strokeLinecap="round" />
          <line x1={seatRight - 12} y1={seatY + 4} x2={seatRight - 6} y2={BODY_DRAW.soleY} stroke={WOOD_DARK} strokeWidth={3.2} strokeLinecap="round" />
        </g>
      );
    }
    const halfWidth = station === 'pullup' ? 74 : 56;
    const barY = geo.hand.y;
    return (
      <g data-layer="station" opacity={0.95}>
        <line x1={geo.hand.x - halfWidth} y1={barY} x2={geo.hand.x + halfWidth} y2={barY} stroke={METAL} strokeWidth={5.5} strokeLinecap="round" />
        <line x1={geo.hand.x - halfWidth + 2} y1={barY - 1.4} x2={geo.hand.x + halfWidth - 2} y2={barY - 1.4} stroke={METAL_LIGHT} strokeWidth={1.6} strokeLinecap="round" />
        <line x1={geo.hand.x - halfWidth} y1={barY} x2={geo.hand.x - halfWidth} y2={BODY_DRAW.soleY} stroke={METAL} strokeWidth={4} strokeLinecap="round" />
        <line x1={geo.hand.x + halfWidth} y1={barY} x2={geo.hand.x + halfWidth} y2={BODY_DRAW.soleY} stroke={METAL} strokeWidth={4} strokeLinecap="round" />
        <line x1={geo.hand.x - halfWidth - 8} y1={BODY_DRAW.soleY} x2={geo.hand.x - halfWidth + 8} y2={BODY_DRAW.soleY} stroke={METAL} strokeWidth={3.4} strokeLinecap="round" />
        <line x1={geo.hand.x + halfWidth - 8} y1={BODY_DRAW.soleY} x2={geo.hand.x + halfWidth + 8} y2={BODY_DRAW.soleY} stroke={METAL} strokeWidth={3.4} strokeLinecap="round" />
      </g>
    );
  };

  const drawEquipment = () => {
    if (!equipment || equipment.kind === 'bodyweight') return null;
    const anchor = equipmentAnchorPoint;
    if (equipment.kind === 'dumbbell') {
      const axis = perp(forearmFrame.u);
      const a = add(anchor, mul(axis, -11));
      const b = add(anchor, mul(axis, 11));
      return (
        <g data-layer="equipment">
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#4b5563" strokeWidth={5} strokeLinecap="round" />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={METAL_LIGHT} strokeWidth={1.8} strokeLinecap="round" />
          <circle cx={a.x} cy={a.y} r={5.4} fill="#2f3a44" stroke="#55636e" strokeWidth={1.1} />
          <circle cx={b.x} cy={b.y} r={5.4} fill="#2f3a44" stroke="#55636e" strokeWidth={1.1} />
          <circle cx={a.x} cy={a.y} r={1.6} fill={METAL_LIGHT} />
          <circle cx={b.x} cy={b.y} r={1.6} fill={METAL_LIGHT} />
        </g>
      );
    }
    const r = clamp(12 + Math.max(0, equipment.weightKg) * 0.05, 12, 22);
    return (
      <g data-layer="equipment">
        <line x1={anchor.x - 36} y1={anchor.y} x2={anchor.x + 18} y2={anchor.y} stroke="#4b5563" strokeWidth={5} strokeLinecap="round" />
        <line x1={anchor.x - 36} y1={anchor.y - 1.3} x2={anchor.x + 18} y2={anchor.y - 1.3} stroke={METAL_LIGHT} strokeWidth={1.7} strokeLinecap="round" />
        <circle cx={anchor.x + 17} cy={anchor.y} r={r * 0.72} fill="#33414c" stroke="#5b6a76" strokeWidth={1.2} />
        <circle cx={anchor.x} cy={anchor.y} r={r} fill="#33414c" stroke="#5b6a76" strokeWidth={1.4} />
        <circle cx={anchor.x} cy={anchor.y} r={r * 0.4} fill="#1f2a33" stroke={METAL_LIGHT} strokeWidth={0.8} />
      </g>
    );
  };

  const drawMuscles = () =>
    (Object.keys(MUSCLES) as MuscleId[]).map((id) => {
      const d = muscleGeometry[id];
      if (!d) return null;
      const raw = muscleIntensity[id];
      const active = typeof raw === 'number' && raw > 0;
      const value = active ? Math.round(clamp(raw, 0, 100)) : 0;
      const fill = active ? heat[id] ?? heatColor(value) : SKIN_INACTIVE;
      const opacity = active ? 0.22 + clamp01(value / 100) * 0.6 : 0.42;
      return (
        <path
          key={id}
          d={d}
          data-muscle={id}
          data-intensity={value}
          fill={fill}
          fillOpacity={opacity}
          stroke={MUSCLE_STROKE}
          strokeOpacity={active ? 0.55 : 0.28}
          strokeWidth={0.7}
          strokeLinejoin="round"
        />
      );
    });

  const jointDot = (p: Point, r: number, far = false) => (
    <g transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
      <circle r={r} fill={far ? SKIN_FAR : '#f6e8d5'} stroke={far ? OUTLINE_FAR : OUTLINE_NEAR} strokeWidth={1.1} opacity={far ? 0.85 : 0.95} />
    </g>
  );

  const floorX = clamp(mix(geo.ankle, geo.farAnkle, 0.5).x, 60, BODY_DRAW.width - 60);
  const headRadius = geo.headRadius;
  const supportX = clamp(
    station === 'seated' ? geo.hip.x + 8 : station === 'bench' ? mix(geo.hip, geo.shoulder, 0.5).x : floorX,
    52,
    BODY_DRAW.width - 52,
  );

  return (
    <svg
      viewBox={`0 0 ${BODY_DRAW.width} ${BODY_DRAW.height}`}
      className={className ?? 'w-full max-w-[340px] select-none'}
      role="img"
      aria-label="Анатомическая модель с углами и зонами мышц"
      data-sex={dimensions.sex}
    >
      <defs>
        <clipPath id={`clip-${rawId}`}>
          <rect x={0} y={0} width={BODY_DRAW.width} height={BODY_DRAW.height} rx={16} />
        </clipPath>
        <linearGradient id={`skin-${rawId}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f1dcc2" />
          <stop offset="100%" stopColor="#e6c9a8" />
        </linearGradient>
        <radialGradient id={`glow-${rawId}`} cx="50%" cy="42%" r="62%">
          <stop offset="0%" stopColor="#fbf7ee" />
          <stop offset="100%" stopColor="#efe8da" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#clip-${rawId})`}>
        <rect x={0} y={0} width={BODY_DRAW.width} height={BODY_DRAW.height} rx={16} fill={PANEL_BG} />
        <rect x={0} y={0} width={BODY_DRAW.width} height={BODY_DRAW.height} rx={16} fill={`url(#glow-${rawId})`} opacity={0.7} />
        <g data-layer="grid" opacity={0.6}>
          {Array.from({ length: 13 }, (_, i) => 16 + i * 24).map((x) => (
            <line key={`gx-${x}`} x1={x} y1={0} x2={x} y2={BODY_DRAW.height} stroke={GRID} strokeWidth={0.8} />
          ))}
          {Array.from({ length: 21 }, (_, i) => 10 + i * 24).map((y) => (
            <line key={`gy-${y}`} x1={0} y1={y} x2={BODY_DRAW.width} y2={y} stroke={GRID} strokeWidth={0.8} />
          ))}
        </g>

        {fit.showFloor && (
          <g data-layer="floor">
            <ellipse
              cx={(supportX * fit.factor + fit.tx).toFixed(1)}
              cy={(fit.floorScreenY + 2).toFixed(1)}
              rx={72}
              ry={7}
              fill="#cbbfa9"
              opacity={0.38}
            />
            <line
              x1={18}
              y1={fit.floorScreenY.toFixed(1)}
              x2={BODY_DRAW.width - 18}
              y2={fit.floorScreenY.toFixed(1)}
              stroke={FLOOR}
              strokeWidth={1.2}
            />
          </g>
        )}

        <g transform={`translate(${fit.tx.toFixed(2)} ${fit.ty.toFixed(2)}) scale(${fit.factor.toFixed(4)})`}>
          {drawStation()}

          <g data-layer="far-leg">
            <path d={limbPaths.thighFar} fill={SKIN_FAR} stroke={OUTLINE_FAR} strokeWidth={1.5} strokeLinejoin="round" />
            <path d={limbPaths.shinFar} fill={SKIN_FAR} stroke={OUTLINE_FAR} strokeWidth={1.5} strokeLinejoin="round" />
            <path d={footPaths.far} fill={SKIN_FAR} stroke={OUTLINE_FAR} strokeWidth={1.4} strokeLinejoin="round" />
            {jointDot(geo.farKnee, 2.6, true)}
            {jointDot(geo.farAnkle, 2.2, true)}
          </g>

          <g data-layer="limbs">
            <path d={limbPaths.upperArm} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.7} strokeLinejoin="round" />
            <path d={limbPaths.forearm} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.6} strokeLinejoin="round" />
            <path d={handShape} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.4} />
            <path d={limbPaths.thighNear} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.8} strokeLinejoin="round" />
            <path d={limbPaths.shinNear} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.7} strokeLinejoin="round" />
            <path d={footPaths.near} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.5} strokeLinejoin="round" />
          </g>

          <g data-layer="torso">
            <path d={torsoSilhouette} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.8} strokeLinejoin="round" />
          </g>

          <g data-layer="head">
            <path d={neckAndHead.neck} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.6} strokeLinejoin="round" />
            <path d={neckAndHead.head} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.8} strokeLinejoin="round" />
            <path d={neckAndHead.hair} fill="#8a6b52" opacity={0.42} />
            <path d={neckAndHead.ear} fill={SKIN_NEAR} stroke={OUTLINE_NEAR} strokeWidth={1.1} opacity={0.9} />
            <line
              x1={neckAndHead.browA.x}
              y1={neckAndHead.browA.y}
              x2={neckAndHead.browB.x}
              y2={neckAndHead.browB.y}
              stroke={OUTLINE_NEAR}
              strokeWidth={1.1}
              strokeLinecap="round"
              opacity={0.55}
            />
          </g>

          <g data-layer="muscles">{drawMuscles()}</g>

          <g data-layer="joints">
            {jointDot(geo.hip, 3.4)}
            {jointDot(geo.shoulder, 3)}
            {jointDot(geo.elbow, 2.7)}
            {jointDot(geo.hand, 2.2)}
            {jointDot(geo.knee, 3.1)}
            {jointDot(geo.ankle, 2.5)}
            <circle cx={geo.hip.x} cy={geo.hip.y} r={1.1} fill={OUTLINE_NEAR} opacity={0.6} />
            <circle cx={geo.shoulder.x} cy={geo.shoulder.y} r={1.1} fill={OUTLINE_NEAR} opacity={0.6} />
            <circle cx={geo.knee.x} cy={geo.knee.y} r={1.1} fill={OUTLINE_NEAR} opacity={0.6} />
            <circle cx={geo.elbow.x} cy={geo.elbow.y} r={1} fill={OUTLINE_NEAR} opacity={0.6} />
          </g>

          {drawEquipment()}
        </g>

        {floorLayout && (
          <g data-layer="floor-label">
            <text
              x={floorLayout.x.toFixed(1)}
              y={floorLayout.y.toFixed(1)}
              fill={TEXT}
              fontSize={FLOOR_FONT_SIZE}
              fontWeight={700}
              textAnchor={floorLayout.anchor}
              opacity={0.88}
            >
              пол
            </text>
          </g>
        )}

        <g data-layer="lengths">
          {lengthLayouts.map((item) => (
            <g key={`len-${item.key}`}>
              <text
                x={item.cx.toFixed(1)}
                y={(item.top + 12.5).toFixed(1)}
                fontSize={LENGTH_NAME_SIZE}
                fill="#8a7760"
                fontWeight={700}
                textAnchor="middle"
                style={LABEL_HALO}
              >
                {item.name}
              </text>
              <text
                x={item.cx.toFixed(1)}
                y={(item.top + 28).toFixed(1)}
                fontSize={LENGTH_VALUE_SIZE}
                fill="#554435"
                fontWeight={800}
                textAnchor="middle"
                style={LABEL_HALO}
              >
                {item.valueText}
              </text>
            </g>
          ))}
        </g>

        <g data-layer="angles">
          {angleLayouts.map((item) => (
            <g key={item.spec.id}>
              <path
                d={arcScreenPath(item.info)}
                fill="none"
                stroke={item.color}
                strokeWidth={2.4}
                strokeLinecap="round"
                opacity={0.95}
              />
              <text
                x={item.cx.toFixed(1)}
                y={(item.cy + ANGLE_FONT_SIZE * 0.34).toFixed(1)}
                fontSize={ANGLE_FONT_SIZE}
                fontWeight={800}
                fill={item.color}
                textAnchor="middle"
                style={LABEL_HALO}
              >
                {item.text}
              </text>
            </g>
          ))}
        </g>

        {/* Служебный маркер масштаба: помогает тестам и не виден пользователю. */}
        <rect
          x={0}
          y={0}
          width={0}
          height={0}
          fill="none"
          data-mannequin-scale={scale.toFixed(3)}
          data-head-radius={headRadius.toFixed(2)}
          data-floor-y={(fit.floorScreenY || 0).toFixed(1)}
        />
      </g>
    </svg>
  );
};
