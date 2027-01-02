import { fileURLToPath } from 'url';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';

/**
 * Face check-in, all on our own server. YuNet finds the face and SFace turns it into 128 numbers.
 * Two photos of the same person give similar numbers. Photos are read and then dropped, never saved.
 */
export const FACE_MODEL = 'sface-2021dec';

// OpenCV gives 0.363 as the match level for comparing two people. A kiosk compares one person
// with everybody, so it asks for more, and for a clear lead over the second-best person.
// shortcut: levels are not tuned on this business's own staff, adjust after a trial with real people
export const MATCH_LEVEL = 0.5;
export const MATCH_LEAD = 0.08;
/** Between two photos taken seconds apart, where the head may be turned. */
const SAME_PERSON_LEVEL = 0.3;

const SIZE = 640;
const CROP = 112;
const MIN_FACE_WIDTH = 100;
const FACE_SCORE = 0.8;
// The nose moves sideways between the eyes when a real head turns, but not on a flat photo.
const STRAIGHT = 0.18;
const TURNED = 0.15;

type Point = [x: number, y: number];
export type Side = 'left' | 'right';

interface Face {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  /** Seen from the camera: left eye, right eye, nose, left and right mouth corner. */
  points: Point[];
}

/** A problem the person in front of the camera can fix. The text is shown to them. */
export class FaceError extends Error {}

const loadModel = (name: string) =>
  ort.InferenceSession.create(fileURLToPath(new URL(`../../models/${name}`, import.meta.url)), {
    logSeverityLevel: 3,
  });
let models: Promise<ort.InferenceSession[]> | null = null;
const getModels = () => (models ??= Promise.all([loadModel('yunet.onnx'), loadModel('sface.onnx')]));

/** Reads a photo into a square of red, green and blue values. */
async function readPhoto(photo: Buffer): Promise<Buffer> {
  try {
    return await sharp(photo, { limitInputPixels: 20_000_000 })
      .rotate()
      .resize(SIZE, SIZE, { fit: 'contain' })
      .flatten()
      .toColourspace('srgb')
      .raw()
      .toBuffer();
  } catch {
    throw new FaceError('This photo could not be read');
  }
}

function overlap(a: Face, b: Face): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h);
}

export async function findFaces(pixels: Buffer): Promise<Face[]> {
  const [detector] = await getModels();
  const input = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    // YuNet expects blue, green, red.
    for (let c = 0; c < 3; c++) input[c * SIZE * SIZE + i] = pixels[i * 3 + 2 - c];
  }
  const out = await detector.run({
    [detector.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]),
  });
  const values = (name: string) => out[name].data as Float32Array;

  // The model looks at the photo in cells of three sizes and gives one possible face per cell.
  const found: Face[] = [];
  for (const cell of [8, 16, 32]) {
    const [cls, obj, box, points] = ['cls', 'obj', 'bbox', 'kps'].map((n) => values(`${n}_${cell}`));
    const perRow = SIZE / cell;
    for (let i = 0; i < perRow * perRow; i++) {
      const score = Math.sqrt(Math.max(cls[i], 0) * Math.max(obj[i], 0));
      if (score < FACE_SCORE) continue;
      const column = i % perRow;
      const row = Math.floor(i / perRow);
      const width = Math.exp(box[i * 4 + 2]) * cell;
      const height = Math.exp(box[i * 4 + 3]) * cell;
      found.push({
        x: (column + box[i * 4]) * cell - width / 2,
        y: (row + box[i * 4 + 1]) * cell - height / 2,
        width,
        height,
        score,
        points: [0, 1, 2, 3, 4].map((p) => [
          (column + points[i * 10 + p * 2]) * cell,
          (row + points[i * 10 + p * 2 + 1]) * cell,
        ]),
      });
    }
  }
  // Neighbouring cells find the same face, so keep the best one of each group.
  const faces: Face[] = [];
  for (const face of found.sort((a, b) => b.score - a.score)) {
    if (faces.every((other) => overlap(face, other) < 0.3)) faces.push(face);
  }
  return faces;
}

// Where SFace expects the eyes, nose and mouth in its 112 x 112 picture.
const FACE_TEMPLATE: Point[] = [
  [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041],
];

const centre = (points: Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

/** Turns, scales and moves the face so its eyes, nose and mouth sit on the template. */
function straighten(pixels: Buffer, points: Point[]): Float32Array {
  const [fx, fy] = centre(points);
  const [tx, ty] = centre(FACE_TEMPLATE);
  let same = 0;
  let cross = 0;
  let size = 0;
  FACE_TEMPLATE.forEach(([x, y], i) => {
    const [px, py] = [points[i][0] - fx, points[i][1] - fy];
    // From template to photo, because every output pixel asks where it comes from.
    same += (x - tx) * px + (y - ty) * py;
    cross += (x - tx) * py - (y - ty) * px;
    size += (x - tx) ** 2 + (y - ty) ** 2;
  });
  const cos = same / size;
  const sin = cross / size;

  const crop = new Float32Array(3 * CROP * CROP);
  for (let y = 0; y < CROP; y++) {
    for (let x = 0; x < CROP; x++) {
      const sx = cos * (x - tx) - sin * (y - ty) + fx;
      const sy = sin * (x - tx) + cos * (y - ty) + fy;
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      if (x0 < 0 || y0 < 0 || x0 >= SIZE - 1 || y0 >= SIZE - 1) continue;
      const [right, down] = [sx - x0, sy - y0];
      for (let c = 0; c < 3; c++) {
        const at = (dx: number, dy: number) => pixels[((y0 + dy) * SIZE + x0 + dx) * 3 + c];
        crop[c * CROP * CROP + y * CROP + x] =
          (at(0, 0) * (1 - right) + at(1, 0) * right) * (1 - down) +
          (at(0, 1) * (1 - right) + at(1, 1) * right) * down;
      }
    }
  }
  return crop;
}

function toUnitLength(values: Float32Array): Float32Array {
  const length = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  return values.map((v) => v / length);
}

export async function describeFace(pixels: Buffer, face: Face): Promise<Float32Array> {
  const [, recogniser] = await getModels();
  const input = new ort.Tensor('float32', straighten(pixels, face.points), [1, 3, CROP, CROP]);
  const out = await recogniser.run({ [recogniser.inputNames[0]]: input });
  return toUnitLength(out[recogniser.outputNames[0]].data as Float32Array);
}

/** 1 is the same face, 0 is nothing alike. Both must have unit length. */
export const likeness = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, v, i) => sum + v * b[i], 0);

/** Where the nose is between the eyes: 0 in the middle, minus is left in the photo, plus is right. */
export function noseOffset([leftEye, rightEye, nose]: Point[]): number {
  const [ex, ey] = [rightEye[0] - leftEye[0], rightEye[1] - leftEye[1]];
  const [nx, ny] = [
    nose[0] - (leftEye[0] + rightEye[0]) / 2,
    nose[1] - (leftEye[1] + rightEye[1]) / 2,
  ];
  // Measured along the line between the eyes, so a tilted head does not count as turned.
  return (nx * ex + ny * ey) / (ex * ex + ey * ey);
}

/** Facing the camera, a person's own left is on the right of the photo. */
export const hasTurned = (from: number, to: number, side: Side) =>
  (side === 'left' ? to - from : from - to) >= TURNED;

async function readFace(photo: Buffer) {
  const pixels = await readPhoto(photo);
  const faces = await findFaces(pixels);
  if (faces.length === 0) throw new FaceError('No face found. Look at the camera in good light.');
  if (faces.length > 1) throw new FaceError('Only one person may stand in front of the camera');
  const [face] = faces;
  if (face.width < MIN_FACE_WIDTH) throw new FaceError('Please come closer to the camera');
  return { offset: noseOffset(face.points), template: await describeFace(pixels, face) };
}

/** Fast multi-face extractor: detects and encodes all faces in a single frame without head-turn delay. */
export async function readAllFaces(photo: Buffer): Promise<Float32Array[]> {
  const pixels = await readPhoto(photo);
  const faces = await findFaces(pixels);
  const valid = faces.filter((f) => f.width >= 60);
  if (valid.length === 0) {
    throw new FaceError('No face found. Look at the camera in good light.');
  }
  return Promise.all(valid.map((f) => describeFace(pixels, f)));
}

/** Reads photos of one person looking straight ahead and returns their average face. */
export async function readStraightFace(photos: Buffer[]) {
  const faces = await Promise.all(photos.map(readFace));
  if (faces.some((f) => Math.abs(f.offset) > STRAIGHT)) {
    throw new FaceError('Look straight at the camera');
  }
  if (faces.some((f) => likeness(f.template, faces[0].template) < MATCH_LEVEL)) {
    throw new FaceError('The photos are not clear. Stand still and try again.');
  }
  const sum = faces[0].template.map((_, i) => faces.reduce((total, f) => total + f.template[i], 0));
  return {
    template: toUnitLength(sum),
    offset: faces.reduce((total, f) => total + f.offset, 0) / faces.length,
  };
}

/** Stops printed photos and still pictures: the same face must turn to the side we asked for. */
export async function checkHeadTurn(
  straight: { template: Float32Array; offset: number },
  photos: Buffer[],
  side: Side
): Promise<void> {
  for (const photo of photos) {
    // A blurred photo in the middle of the movement is normal, so the next one gets its chance.
    const face = await readFace(photo).catch((err) => {
      if (err instanceof FaceError) return null;
      throw err;
    });
    if (!face || !hasTurned(straight.offset, face.offset, side)) continue;
    if (likeness(face.template, straight.template) >= SAME_PERSON_LEVEL) return;
  }
  throw new FaceError('Turn your head to the side when asked, then try again');
}

export interface KnownFace {
  employeeId: number;
  template: Float32Array;
}

/** The person this face belongs to, or null when nobody is a clear match. */
export function matchFace(face: Float32Array, people: KnownFace[]) {
  const [best, second] = people
    .map((p) => ({ employeeId: p.employeeId, score: likeness(face, p.template) }))
    .sort((a, b) => b.score - a.score);
  if (!best || best.score < MATCH_LEVEL) return null;
  if (second && best.score - second.score < MATCH_LEAD) return null;
  return best;
}

export const templateToBytes = (template: Float32Array) =>
  Buffer.from(template.buffer, template.byteOffset, template.byteLength);

export const bytesToTemplate = (bytes: Buffer) => new Float32Array(new Uint8Array(bytes).buffer);
