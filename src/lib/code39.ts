const PATTERNS: Record<string, string> = {
  "0": "nnnwwnwnn",
  "1": "wnnwnnnnw",
  "2": "nnwwnnnnw",
  "3": "wnwwnnnnn",
  "4": "nnnwwnnnw",
  "5": "wnnwwnnnn",
  "6": "nnwwwnnnn",
  "7": "nnnwnnwnw",
  "8": "wnnwnnwnn",
  "9": "nnwwnnwnn",
  A: "wnnnnwnnw",
  B: "nnwnnwnnw",
  C: "wnwnnwnnn",
  D: "nnnnwwnnw",
  E: "wnnnwwnnn",
  F: "nnwnwwnnn",
  G: "nnnnnwwnw",
  H: "wnnnnwwnn",
  I: "nnwnnwwnn",
  J: "nnnnwwwnn",
  K: "wnnnnnnww",
  L: "nnwnnnnww",
  M: "wnwnnnnwn",
  N: "nnnnwnnww",
  O: "wnnnwnnwn",
  P: "nnwnwnnwn",
  Q: "nnnnnnwww",
  R: "wnnnnnwwn",
  S: "nnwnnnwwn",
  T: "nnnnwnwwn",
  U: "wwnnnnnnw",
  V: "nwwnnnnnw",
  W: "wwwnnnnnn",
  X: "nwnnwnnnw",
  Y: "wwnnwnnnn",
  Z: "nwwnwnnnn",
  "-": "nwnnnnwnw",
  ".": "wwnnnnwnn",
  " ": "nwwnnnwnn",
  "*": "nwnnwnwnn",
  $: "nwnwnwnnn",
  "/": "nwnwnnnwn",
  "+": "nwnnnwnwn",
  "%": "nnnwnwnwn",
};

export function code39Encodable(value: string): boolean {
  return [...value.toUpperCase()].every((ch) => ch in PATTERNS && ch !== "*");
}

export function code39Svg(value: string, height = 56): string {
  const text = value.trim().toUpperCase();
  const payload = `*${[...text].filter((ch) => ch in PATTERNS && ch !== "*").join("")}*`;
  const unit = 2;
  const quiet = 10;
  let x = quiet;
  const bars: string[] = [];
  for (const [index, ch] of [...payload].entries()) {
    const pattern = PATTERNS[ch];
    if (!pattern) continue;
    if (index > 0) x += unit;
    for (let i = 0; i < pattern.length; i += 1) {
      const wide = pattern[i] === "w";
      const width = wide ? unit * 3 : unit;
      if (i % 2 === 0) {
        bars.push(
          `<rect x="${x}" y="0" width="${width}" height="${height}" fill="currentColor"/>`,
        );
      }
      x += width;
    }
  }
  const width = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">${bars.join("")}</svg>`;
}
