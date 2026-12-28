// Tap zones for the front and back body images. Pure geometry, no app imports.

export type BodyView = 'front' | 'back';
type Side = 'left' | 'right';
type Point = [number, number];

export type BodyZone = {
  id: string;
  /** Lower-case name including the patient's side, e.g. "left forearm". */
  name: string;
  side: Side | null;
  polygon: Point[];
};

export const BODY_IMAGE_WIDTH = 704;
export const BODY_IMAGE_HEIGHT = 1480;

// Points are measured on the original 1024 x 1536 artwork. The app images are cropped from (160, 20).
const CROP_X = 160;
const CROP_Y = 20;
const ARTWORK_WIDTH = 1024;

type Shape = { id: string; name: string; points: Point[] };

const FRONT_CENTRE: Shape[] = [
  { id: 'head', name: 'head', points: [[428, 28], [596, 28], [596, 100], [428, 100]] },
  { id: 'face', name: 'face', points: [[428, 100], [596, 100], [596, 165], [558, 214], [466, 214], [428, 165]] },
  { id: 'neck', name: 'neck', points: [[428, 165], [466, 214], [558, 214], [596, 165], [596, 235], [612, 262], [412, 262], [428, 235]] },
  { id: 'chest', name: 'chest', points: [[412, 262], [612, 262], [640, 285], [640, 440], [625, 530], [399, 530], [384, 440], [384, 285]] },
  { id: 'abdomen', name: 'abdomen', points: [[399, 530], [625, 530], [640, 620], [384, 620]] },
  { id: 'pelvis', name: 'pelvis', points: [[384, 620], [640, 620], [660, 700], [512, 770], [364, 700]] },
];

const BACK_CENTRE: Shape[] = [
  { id: 'head', name: 'head', points: [[428, 28], [596, 28], [596, 180], [428, 180]] },
  { id: 'neck', name: 'neck', points: [[428, 180], [596, 180], [596, 235], [612, 262], [412, 262], [428, 235]] },
  { id: 'upper_back', name: 'upper back', points: [[412, 262], [612, 262], [640, 285], [640, 440], [634, 470], [390, 470], [384, 440], [384, 285]] },
  { id: 'lower_back', name: 'lower back', points: [[390, 470], [634, 470], [625, 530], [640, 620], [384, 620], [399, 530]] },
];

// Drawn for the left half of the screen, then mirrored for the right half.
const SCREEN_LEFT_LIMBS: Shape[] = [
  { id: 'shoulder', name: 'shoulder', points: [[300, 262], [412, 262], [384, 285], [384, 365], [300, 365]] },
  { id: 'upper_arm', name: 'upper arm', points: [[300, 365], [384, 365], [384, 440], [370, 490], [280, 490]] },
  { id: 'elbow', name: 'elbow', points: [[280, 490], [370, 490], [350, 565], [245, 565]] },
  { id: 'forearm', name: 'forearm', points: [[245, 565], [350, 565], [292, 680], [215, 680]] },
  { id: 'hand', name: 'hand', points: [[165, 680], [292, 680], [292, 830], [165, 830]] },
  { id: 'knee', name: 'knee', points: [[355, 985], [512, 985], [512, 1085], [355, 1085]] },
  { id: 'lower_leg', name: 'lower leg', points: [[345, 1085], [512, 1085], [512, 1340], [345, 1340]] },
  { id: 'foot', name: 'foot', points: [[320, 1340], [512, 1340], [512, 1495], [320, 1495]] },
];

const FRONT_THIGH: Shape = { id: 'thigh', name: 'thigh', points: [[364, 700], [512, 770], [512, 985], [355, 985], [350, 830]] };
const BACK_THIGH: Shape = { id: 'thigh', name: 'thigh', points: [[355, 775], [512, 775], [512, 985], [355, 985]] };
const BUTTOCK: Shape = { id: 'buttock', name: 'buttock', points: [[384, 620], [512, 620], [512, 775], [355, 775]] };

const normalise = ([x, y]: Point): Point => [
  (x - CROP_X) / BODY_IMAGE_WIDTH,
  (y - CROP_Y) / BODY_IMAGE_HEIGHT,
];

function buildZones(centre: Shape[], limbs: Shape[], screenLeftIs: Side): BodyZone[] {
  const screenRightIs: Side = screenLeftIs === 'left' ? 'right' : 'left';
  const limb = (shape: Shape, side: Side, mirrored: boolean): BodyZone => ({
    id: `${side}_${shape.id}`,
    name: `${side} ${shape.name}`,
    side,
    polygon: shape.points.map(([x, y]) => normalise([mirrored ? ARTWORK_WIDTH - x : x, y])),
  });
  return [
    ...centre.map((shape) => ({
      id: shape.id,
      name: shape.name,
      side: null,
      polygon: shape.points.map(normalise),
    })),
    ...limbs.flatMap((shape) => [limb(shape, screenLeftIs, false), limb(shape, screenRightIs, true)]),
  ];
}

// Facing the patient, their right side is on the left of the screen. From behind, it is the reverse.
export const BODY_ZONES: Record<BodyView, BodyZone[]> = {
  front: buildZones(FRONT_CENTRE, [...SCREEN_LEFT_LIMBS, FRONT_THIGH], 'right'),
  back: buildZones(BACK_CENTRE, [...SCREEN_LEFT_LIMBS, BUTTOCK, BACK_THIGH], 'left'),
};

function contains(polygon: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** x and y are fractions (0 to 1) of the image. Returns null outside the body zones. */
export function findZone(view: BodyView, x: number, y: number): BodyZone | null {
  return BODY_ZONES[view].find((zone) => contains(zone.polygon, x, y)) ?? null;
}

export function getZone(view: BodyView, id: string): BodyZone | null {
  return BODY_ZONES[view].find((zone) => zone.id === id) ?? null;
}

export function zoneCentre(zone: BodyZone): { x: number; y: number } {
  const count = zone.polygon.length;
  return {
    x: zone.polygon.reduce((sum, point) => sum + point[0], 0) / count,
    y: zone.polygon.reduce((sum, point) => sum + point[1], 0) / count,
  };
}

/** Short label for checking a tap, e.g. "Patient's LEFT forearm, front". */
export function zoneLabel(view: BodyView, zone: BodyZone): string {
  const name = zone.side ? zone.name.replace(zone.side, zone.side.toUpperCase()) : zone.name;
  return `Patient's ${name}, ${view}`;
}

/** Wording for the injury sentence, e.g. "front of the left forearm" or "chest". */
export function zonePhrase(view: BodyView, zone: BodyZone): string {
  const otherView: BodyView = view === 'front' ? 'back' : 'front';
  return getZone(otherView, zone.id) ? `${view} of the ${zone.name}` : zone.name;
}
