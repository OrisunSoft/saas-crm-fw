import assert from 'node:assert';
import { layoutSeats } from '../src/lib/seating.ts';

for (const [inner, outer] of [[188, 470], [151, 260]]) {
  for (const count of [0, 1, 2, 7, 26, 120, 400, 1000]) {
    const { seats, size } = layoutSeats(count, inner, outer);
    assert.equal(seats.length, count, `everyone gets a seat (${count})`);
    seats.forEach((a, i) =>
      seats.slice(i + 1).forEach((b) => {
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        assert(gap > size * 0.9, `seats do not overlap (${count} people)`);
      })
    );
    console.log(`${count} people: seat size ${size}`);
  }
}
console.log('Seating checks passed');
