type Pixel = { x: number; y: number };
type Group = Pixel & { indices: number[] };

// Merge neighboring screen positions, updating the center as each group grows.
export function clusterPixels(pixels: Pixel[], gap: number) {
  const groups: Group[] = [];
  pixels.forEach(({ x, y }, index) => {
    let group: Group = { x, y, indices: [index] };
    for (;;) {
      const neighbor = groups.findIndex((g) =>
        Math.abs(g.x - group.x) < gap && Math.abs(g.y - group.y) < gap * 0.84);
      if (neighbor < 0) break;
      const [other] = groups.splice(neighbor, 1);
      const a = group.indices.length;
      const b = other.indices.length;
      group = {
        x: (group.x * a + other.x * b) / (a + b),
        y: (group.y * a + other.y * b) / (a + b),
        indices: [...other.indices, ...group.indices],
      };
    }
    groups.push(group);
  });
  return groups;
}
