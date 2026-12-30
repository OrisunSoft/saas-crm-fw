import assert from 'node:assert';
import { layoutFunnel } from '../src/lib/funnel.ts';

for (const values of [[42, 60, 59, 72, 35, 30], [0, 0, 0, 0, 0, 0], [500, 1, 0, 0, 1, 0]]) {
  const bands = layoutFunnel(values);
  const last = bands[bands.length - 1];
  assert(Math.abs(last.top + last.height - 1) < 1e-9, 'the bands fill the funnel exactly');
  assert(bands.every((b) => b.height > 0.05), 'every stage has room for its label');
}
const [first, second] = layoutFunnel([20, 40]);
assert(Math.abs(second.height / first.height - 2) < 1e-9, 'twice the deals is twice the height');
console.log('Funnel checks passed');
