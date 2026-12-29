// Draws the icon: half a play button standing on the waterline, and its
// reflection completing the triangle. Usage: node tools/make_icons.mjs (needs rsvg-convert)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "icons");
mkdirSync(out, { recursive: true });

// Fewer, thicker slices at small sizes so the mark stays readable in the toolbar.
const SLICES = {
  big: [[68, 74, 0], [78, 84, 5], [88, 93, -4], [97, 101, 3]],
  mid: [[69, 78, 0], [84, 92, 6]],
  small: [[72, 84, 0], [93, 103, 8]],
};

export function icon(kind, { pad = 0 } = {}) {
  const left = kind === "small" ? 34 : 38;
  const tip = kind === "small" ? 108 : 102;
  const top = kind === "small" ? 18 : 22;
  const line = 64;
  const edge = (y) => left + (tip - left) * (1 - (y - line) / (line - top)); // reflected slanted edge
  const slices = SLICES[kind].map(([a, b, dx], n) => {
    const x2a = edge(a), x2b = edge(b);
    return `<path d="M${left + dx} ${a}H${x2a + dx}L${x2b + dx} ${b}H${left + dx}Z" fill="#ffc98a" opacity="${kind === "small" ? 0.9 - n * 0.2 : 0.9 - n * 0.14}"/>`;
  }).join("");
  const r = kind === "small" ? 26 : 28;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${128 + pad * 2} ${128 + pad * 2}">
  <defs><clipPath id="c"><rect width="128" height="128" rx="${r}"/></clipPath></defs>
  <g clip-path="url(#c)">
    <rect width="128" height="${line}" fill="#23566a"/>
    <rect y="${line}" width="128" height="${128 - line}" fill="#123440"/>
    <path d="M${left} ${top}L${tip} ${line}H${left}Z" fill="#ffc98a" stroke="#ffc98a" stroke-width="${kind === "small" ? 0 : 5}" stroke-linejoin="round"/>
    ${slices}
  </g></svg>`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // The store asks for 96px of artwork inside the 128px icon.
  for (const [size, kind, pad] of [[16, "small", 0], [32, "mid", 0], [48, "mid", 0], [128, "big", 21.33]]) {
    const svg = join(out, `.tmp-${size}.svg`);
    writeFileSync(svg, icon(kind, { pad }));
    execFileSync("rsvg-convert", ["-w", size, "-h", size, svg, "-o", join(out, `icon${size}.png`)]);
    execFileSync("rm", [svg]);
  }
  writeFileSync(join(out, "icon.svg"), icon("big"));
}
