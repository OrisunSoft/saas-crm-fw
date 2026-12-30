// Self-check for face matching rules. Uses no camera, photo or database.
import assert from 'node:assert/strict';
import {
  bytesToTemplate, hasTurned, matchFace, MATCH_LEAD, MATCH_LEVEL, noseOffset, templateToBytes,
} from '../utils/face.js';

// Two numbers are enough: the first says how alike the face is to `me`.
const me = new Float32Array([1, 0]);
const person = (employeeId: number, score: number) => ({
  employeeId,
  template: new Float32Array([score, Math.sqrt(1 - score * score)]),
});
const match = (...scores: number[]) => matchFace(me, scores.map((s, i) => person(i + 1, s)));

assert.equal(match(), null, 'nobody registered');
assert.equal(match(0.8)?.employeeId, 1);
assert.equal(match(0.2, 0.9, 0.3)?.employeeId, 2);
assert.equal(match(MATCH_LEVEL - 0.01), null, 'not alike enough');
assert.equal(match(0.8, 0.8 - MATCH_LEAD / 2), null, 'two people look alike, so ask again');

assert.deepEqual(bytesToTemplate(templateToBytes(me)), me);

// Eyes at 100 and 200. Facing the camera, the person's left is on the right of the photo.
const nose = (x: number) => noseOffset([[100, 100], [200, 100], [x, 150], [0, 0], [0, 0]]);
assert.equal(nose(150), 0);
assert.ok(hasTurned(nose(150), nose(180), 'left') && !hasTurned(nose(150), nose(180), 'right'));
assert.ok(hasTurned(nose(150), nose(120), 'right') && !hasTurned(nose(150), nose(155), 'left'));
console.log('Face checks passed');
