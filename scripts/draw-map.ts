// Draws the architecture map from the links between the notes in
// docs/architecture, the way Obsidian's graph view would. Run with --check to
// fail instead of writing when a link, a file path or the map is out of date.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const ROOT = 'docs/architecture';
const checking = process.argv.includes('--check');
const problems: string[] = [];

interface Node { path: string; name: string; group: string; links: Set<string>; x: number; y: number }

const linksIn = (path: string) =>
  [...readFileSync(join(ROOT, path), 'utf8').matchAll(/\]\(([^)#\s]+\.md)\)/g)].map((match) => normalize(join(dirname(path), match[1]!)));

const notes = (readdirSync(ROOT, { recursive: true }) as string[])
  .map((path) => path.replaceAll('\\', '/')).filter((path) => path.endsWith('.md') && path !== 'README.md').sort();

// The index says which group each note is in. It is left off the map, where it
// would only be linked to everything.
const nodes = new Map<string, Node>();
let group = '';
for (const line of readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n')) {
  if (line.startsWith('## ')) group = line.slice(3);
  const link = /^- \[([^\]]+)\]\(([^)]+\.md)\)/.exec(line);
  if (link) nodes.set(link[2]!, { path: link[2]!, name: link[1]!, group, links: new Set(), x: 0, y: 0 });
}
for (const path of notes) {
  if (!nodes.has(path)) problems.push(`${path} is not in the index`);
  for (const target of linksIn(path)) {
    if (!existsSync(join(ROOT, target))) problems.push(`${path} links to ${target}, which does not exist`);
    if (target === path || !nodes.has(target)) continue;
    nodes.get(path)?.links.add(target);
    nodes.get(target)!.links.add(path);
  }
  for (const [, file] of readFileSync(join(ROOT, path), 'utf8').matchAll(/`((?:engine|shared|server|web|migrations|scripts|\.github)\/[\w./-]+)`/g))
    if (!existsSync(file!)) problems.push(`${path} names ${file}, which does not exist`);
}
for (const node of nodes.values()) if (!existsSync(join(ROOT, node.path))) problems.push(`The index links to ${node.path}, which does not exist`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// ---- Layout: linked notes pull together, and every pair pushes apart.
const WIDTH = 960;
const HEIGHT = 620;
const all = [...nodes.values()];
all.forEach((node, i) => {
  const angle = i * 2.4;
  node.x = Math.cos(angle) * 40 * Math.sqrt(i + 1);
  node.y = Math.sin(angle) * 40 * Math.sqrt(i + 1);
});
for (let step = 0; step < 1500; ++step) {
  const heat = 12 * (1 - step / 1500) + 0.05;
  const push = all.map(() => [0, 0] as [number, number]);
  all.forEach((a, i) => all.forEach((b, j) => {
    if (i === j) return;
    const dx = a.x - b.x;
    const dy = (a.y - b.y) * 1.5; // Labels are wide, so rows may sit closer than columns.
    const distance = Math.hypot(dx, dy) || 1;
    const force = 21_000 / distance ** 2 - (a.links.has(b.path) ? distance / 28 : 0);
    push[i]![0] += (dx / distance) * force;
    push[i]![1] += (dy / distance) * force;
  }));
  all.forEach((node, i) => {
    const [x, y] = push[i]!;
    const fx = x - node.x * 0.02;
    const fy = y - node.y * 0.05;
    const size = Math.hypot(fx, fy) || 1;
    node.x += (fx / size) * Math.min(size, heat);
    node.y += (fy / size) * Math.min(size, heat);
  });
}
const span = (key: 'x' | 'y') => [Math.min(...all.map((n) => n[key])), Math.max(...all.map((n) => n[key]))] as const;
const [left, right] = span('x');
const [top, bottom] = span('y');
for (const node of all) {
  node.x = Math.round(110 + ((node.x - left) / (right - left)) * (WIDTH - 220));
  node.y = Math.round(36 + ((node.y - top) / (bottom - top)) * (HEIGHT - 120));
}

// ---- Drawing
const GROUPS = [...new Set(all.map((node) => node.group))];
const THEMES = {
  light: { back: '#ffffff', line: '#c9c9cf', text: '#2b2b30', colours: ['#c2255c', '#1c7ed6', '#2b8a3e', '#b35c00', '#7048c6'] },
  dark: { back: '#1e1e1e', line: '#4a4a50', text: '#dadada', colours: ['#f783ac', '#74c0fc', '#8ce99a', '#ffc078', '#b197fc'] },
};
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

for (const [theme, { back, line, text, colours }] of Object.entries(THEMES)) {
  const colour = (name: string) => colours[GROUPS.indexOf(name) % colours.length];
  const lines = all.flatMap((a) => [...a.links].filter((path) => path > a.path).map((path) => {
    const b = nodes.get(path)!;
    return `<path d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
  }));
  const dots = all.map((node) => {
    const radius = Math.round(5 + node.links.size * 1.3);
    return `<circle cx="${node.x}" cy="${node.y}" r="${radius}" fill="${colour(node.group)}"/><text x="${node.x}" y="${node.y + radius + 16}">${escape(node.name)}</text>`;
  });
  const key = GROUPS.map((name, i) => `<circle cx="${40 + i * 180}" cy="${HEIGHT - 22}" r="6" fill="${colour(name)}"/><text x="${54 + i * 180}" y="${HEIGHT - 17}" text-anchor="start">${escape(name)}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14">
<rect width="${WIDTH}" height="${HEIGHT}" rx="8" fill="${back}"/>
<g stroke="${line}" stroke-width="1.2">
${lines.join('\n')}
</g>
<g fill="${text}" text-anchor="middle" stroke="${back}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">
${[...dots, ...key].join('\n').replaceAll('<circle', '<circle stroke="none"')}
</g>
</svg>
`;
  const file = join(ROOT, `map-${theme}.svg`);
  if (!checking) writeFileSync(file, svg);
  else if (!existsSync(file) || readFileSync(file, 'utf8') !== svg) {
    console.error(`${file} is out of date. Run npm run map.`);
    process.exitCode = 1;
  }
}
