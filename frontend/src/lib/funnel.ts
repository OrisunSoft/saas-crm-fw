const NECK_START = 0.8; // from here down the funnel is a straight pipe
const NECK_WIDTH = 0.2;
const SMALLEST = 0.075; // keeps room for the label of a stage with few or no deals

/** Width of the funnel at a height, both from 0 to 1. */
const widthAt = (y: number) =>
  y >= NECK_START ? NECK_WIDTH : 1 - (1 - NECK_WIDTH) * (y / NECK_START);

/** The outline never changes. The number of deals in a stage decides the height of its band. */
export function layoutFunnel(values: number[]) {
  const total = values.reduce((sum, v) => sum + v, 0) || 1;
  const shares = values.map((v) => Math.max(v / total, SMALLEST));
  const all = shares.reduce((sum, s) => sum + s, 0);

  let bottom = 0;
  return shares.map((share) => {
    const top = bottom;
    const height = share / all;
    bottom = top + height;
    const bends = [top, NECK_START, bottom].filter((y, i) => i !== 1 || (y > top && y < bottom));
    const point = (y: number, side: 1 | -1) =>
      `${50 + side * widthAt(y) * 50}% ${((y - top) / height) * 100}%`;
    const edges = [
      ...bends.map((y) => point(y, 1)),
      ...bends.reverse().map((y) => point(y, -1)),
    ];
    return {
      top,
      height,
      shape: `polygon(${edges.join(', ')})`,
      /** Right edge at the middle of the band, where its label starts. */
      labelAt: 0.5 + widthAt(top + height / 2) / 2,
    };
  });
}
