function iso(x: number, y: number, z: number): string {
  const sx = (x - y) * 30 + 132;
  const sy = (x + y) * 15 - z * 26 + 108;
  return `${sx.toFixed(1)},${sy.toFixed(1)}`;
}

function poly(points: Array<[number, number, number]>): string {
  return points.map(([x, y, z]) => iso(x, y, z)).join(" ");
}

function Stud({ x, y }: { x: number; y: number }) {
  const h = 1.2;
  const t = 1.52;
  const r = 0.32;
  return (
    <g>
      <polygon
        fill="#9B0E24"
        points={poly([
          [x + r, y - r, h],
          [x + r, y + r, h],
          [x + r, y + r, t],
          [x + r, y - r, t],
        ])}
      />
      <polygon
        fill="#C8102E"
        points={poly([
          [x - r, y + r, h],
          [x + r, y + r, h],
          [x + r, y + r, t],
          [x - r, y + r, t],
        ])}
      />
      <polygon
        fill="#FF4D5A"
        points={poly([
          [x - r, y - r, t],
          [x + r, y - r, t],
          [x + r, y + r, t],
          [x - r, y + r, t],
        ])}
      />
      <polygon
        fill="#FFD0D4"
        opacity="0.45"
        points={poly([
          [x - r * 0.45, y - r * 0.45, t + 0.04],
          [x + r * 0.15, y - r * 0.45, t + 0.04],
          [x + r * 0.15, y - r * 0.1, t + 0.04],
          [x - r * 0.45, y - r * 0.1, t + 0.04],
        ])}
      />
    </g>
  );
}

export function LegoBrick() {
  const h = 1.2;
  return (
    <svg className="dash-hero-brick" viewBox="0 0 260 170" aria-hidden>
      <polygon
        fill="#7A0B1C"
        points={poly([
          [4, 0, h],
          [4, 2, h],
          [4, 2, 0],
          [4, 0, 0],
        ])}
      />
      <polygon
        fill="#C8102E"
        points={poly([
          [0, 2, h],
          [4, 2, h],
          [4, 2, 0],
          [0, 2, 0],
        ])}
      />
      <polygon
        fill="#E23D4C"
        points={poly([
          [0, 0, h],
          [4, 0, h],
          [4, 2, h],
          [0, 2, h],
        ])}
      />
      {[0, 1, 2, 3].flatMap((col) =>
        [0, 1].map((row) => <Stud key={`${col}-${row}`} x={0.5 + col} y={0.5 + row} />),
      )}
    </svg>
  );
}
