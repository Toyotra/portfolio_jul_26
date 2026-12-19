// The one list the whole game runs on. Every real portfolio entry gets a record that ties together its
// content (data), its asteroid (pos, radius), its map
// marker and how far the visitor has got with it. Names and text come straight from the site's content.
// Progress isn't saved: every visit starts with everything still to find.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export const STATUS = { hidden: 'undiscovered', revealed: 'capsule found', discovered: 'discovered' };

export function createRegistry({ projects, experiences }) {
  const list = [
    ...projects.map((p, index) => ({ kind: 'project', index, name: p.short, sub: p.tag, date: p.date, text: p.sub || p.description, data: p, key: p.slug || p.short })),
    ...['work', 'volunteer', 'fellowships'].flatMap((group) => (experiences[group] || []).map((w, index) => ({
      kind: 'experience', group, index, name: w.name, sub: w.company, date: w.date, text: w.description, data: w, key: `${w.company}/${w.name}`,
    }))),
  ];
  try { localStorage.removeItem('perihelion.discoveries'); } catch { /* an earlier version saved it; clear that out */ }

  // projects and experiences take turns along a spiral, so both kinds turn up in every direction
  const turns = [], a = list.filter((e) => e.kind === 'project'), b = list.filter((e) => e.kind === 'experience');
  while (a.length || b.length) { if (a.length) turns.push(a.shift()); if (b.length) turns.push(b.shift()); }
  turns.forEach((e, i) => {
    e.id = `${e.kind}:${e.key}`;
    e.status = 'hidden';
    e.radius = 8500 + ((i * 37) % 5) * 900;
    if (i === 0) { e.intro = true; e.pos = { x: 5000, y: -3000, z: -120000 }; return; } // the first one is dead ahead
    const r = 170000 + 46000 * i ** 0.94, ang = i * GOLDEN + 0.5;
    e.pos = { x: Math.sin(ang) * r, y: Math.sin(i * 1.7) * 52000, z: -Math.cos(ang) * r };
  });

  const subs = new Set();
  return {
    entries: turns,
    get found() { return turns.filter((e) => e.status === 'discovered').length; },
    set(e, status) {
      if (e.status === status || (e.status === 'discovered' && status === 'revealed')) return;
      e.status = status;
      subs.forEach((f) => f(e));
    },
    reset() { for (const e of turns) e.status = 'hidden'; subs.forEach((f) => f(null)); },
    onChange(f) { subs.add(f); },
  };
}
