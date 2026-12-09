type Point = number[];
export function terrainSpline(segments: Point[][]): string {
  const key = (p: Point) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  const adjacent = new Map<string, number[]>();
  segments.forEach((segment, i) =>
    segment.forEach((p) => adjacent.set(key(p), [...(adjacent.get(key(p)) ?? []), i])),
  );
  const used = new Set<number>();
  const format = (p: Point) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  let path = "";
  const trace = (start: Point, first: number) => {
    const points = [start];
    let edge: number | undefined = first;
    while (edge !== undefined && !used.has(edge)) {
      used.add(edge);
      const segment: Point[] = segments[edge];
      const next: Point = key(segment[0]) === key(points[points.length - 1]) ? segment[1] : segment[0];
      points.push(next);
      edge = adjacent.get(key(next))?.find((i) => !used.has(i));
    }
    const closed = key(points[0]) === key(points[points.length - 1]);
    if (closed) points.pop();
    const at = (i: number) =>
      closed
        ? points[(i + points.length) % points.length]
        : points[Math.max(0, Math.min(points.length - 1, i))];
    const control = (p: Point, before: Point, after: Point, direction: number) => [
      Math.max(0, Math.min(600, p[0] + (direction * (after[0] - before[0])) / 6)),
      Math.max(0, Math.min(220, p[1] + (direction * (after[1] - before[1])) / 6)),
    ];
    path += `M${format(points[0])}`;
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
      path += `C${format(control(at(i), at(i - 1), at(i + 1), 1))} ${format(control(at(i + 1), at(i), at(i + 2), -1))} ${format(at(i + 1))}`;
    }
    if (closed) path += "Z";
  };
  // Open contours first, then closed loops, keeping a continuous tangent at joins.
  segments.forEach((segment, i) => {
    const start = segment.find((p) => adjacent.get(key(p))?.length === 1);
    if (start && !used.has(i)) trace(start, i);
  });
  segments.forEach((segment, i) => {
    if (!used.has(i)) trace(segment[0], i);
  });
  return path;
}
