const ARC_START = Math.PI / 12; // rows run from 15 to 165 degrees around the stage
const ARC = Math.PI - 2 * ARC_START;
export const STAGE_TOP = 24;

/**
 * Places seats in curved rows. Picks the biggest seat size that fits everyone.
 */
export function layoutSeats(count: number, innerRadius: number, outerRadius: number) {
  const seatsInRow = (radius: number, size: number) => Math.floor((ARC * radius) / size) + 1;

  let size = 66;
  let rows: number[] = [];
  for (; size > 6; size--) {
    rows = [];
    let room = 0;
    for (let r = innerRadius; r <= outerRadius && room < count; r += size) {
      rows.push(r);
      room += seatsInRow(r, size);
    }
    if (room >= count) break;
  }

  // Fill all rows to the same level, so that the back row is never half empty.
  const room = rows.map((r) => seatsInRow(r, size));
  const totalRoom = room.reduce((a, b) => a + b, 0);
  let left = count;
  let roomLeft = totalRoom;
  const seats = rows.flatMap((radius, row) => {
    const inRow = Math.round((left * room[row]) / roomLeft);
    left -= inRow;
    roomLeft -= room[row];
    return Array.from({ length: inRow }, (_, i) => {
      const angle = Math.PI - ARC_START - ARC * (inRow === 1 ? 0.5 : i / (inRow - 1));
      return { row, angle, x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    });
  });
  // Left to right, so that each department sits together in one block.
  seats.sort((a, b) => b.angle - a.angle || a.row - b.row);
  return { seats, size, depth: rows[rows.length - 1] ?? innerRadius };
}
