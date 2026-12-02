/**
 * Regenerates README_REVIEW.md: every Khmer string ({kh, en} pair) exported by
 * src/puzzles/LoreData.ts, as tick-box tables for a native Khmer reviewer.
 * Usage: npm run review:khmer
 */
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const server = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const lore = await server.ssrLoadModule('/src/puzzles/LoreData.ts');
await server.close();
const rows = {};
const walk = (exp, p, v) => {
  if (v && typeof v === 'object') {
    if (typeof v.kh === 'string' && typeof v.en === 'string') {
      (rows[exp] ??= []).push({ path: p, kh: v.kh, en: v.en });
      return;
    }
    if (typeof v.speaker === 'string' && v.text) {
      walk(exp, `${p} (${v.speaker})`, v.text);
      return;
    }
    for (const [k, c] of Object.entries(v)) walk(exp, p ? `${p}.${k}` : k, c);
  }
};
for (const [name, value] of Object.entries(lore)) walk(name, '', value);
const cell = (s) => s.replace(/\|/g, '\|').replace(/\n/g, '<br>');
const SECTIONS = [
  ['MONK_DIALOGUE', 'Old Monk — first conversation (ward teaching + rosary request)'],
  ['MONK_REPEAT_DIALOGUE', 'Old Monk — repeat line'],
  ['MONK_ROSARY_DIALOGUE', 'Old Monk — rosary returned → Blessed Katha Amulet'],
  ['MONK_BLESSING_DIALOGUE', 'Old Monk — blessing (after the rosary)'],
  ['BARKS', 'Barks (short spoken lines: Vireak thoughts, spirit voice)'],
  ['WHISPERS', 'Stereo whispers (played opposite the spirit)'],
  ['INSCRIPTION_TEXTS', 'Hidden inscriptions (Bronze Mirror vision)'],
  ['RANKS', 'Ending rank titles'],
  ['CHAPTER_TITLES', 'Chapter titles'],
  ['SPEAKER_NAMES', 'Speaker names'],
  ['ITEM_NAMES', 'Item names'],
  ['ZODIAC_DIALS', 'Zodiac dial labels (12-year cycle animals + dial names)'],
  ['PROMPTS', 'Interaction prompts ([E] …)'],
  ['CONTROLS_LIST', 'Controls list'],
  ['STRINGS', 'UI strings (menus, HUD, toasts, endings, settings)'],
];
let out = `# README_REVIEW — Khmer text for native review

Everything below is Khmer that **I (the engineer) wrote or completed**. The manuscript bodies
2–8 were supplied verbatim in the brief and are not listed except where noted. Please have a
native Khmer speaker check each line for grammar, register (the monk addresses Vireak as «កូនអើយ», Vireak calls him «លោកតា»;
please check that monk speech uses suitably respectful/religious vocabulary), spelling with subscripts (ជើងអក្សរ) and cultural fit, then tick
the box. All strings live in \`src/puzzles/LoreData.ts\` (one place to edit); one menu label lives in
\`src/ui/ScreenOverlays.ts\` («ម៉ឺនុយ» · Menu).

Generated from the source on ${new Date().toISOString().slice(0, 10)} — ${Object.entries(rows).filter(([k]) => k !== 'MANUSCRIPTS').reduce((n, [, r]) => n + r.length, 0) + 1} strings.

## Manuscript I — completed ending

The brief's Manuscript I text was cut off; I completed its final clause. Please check the part after
«ពួកវាបានប្រើល្បិចបាចប្រាក់ដួងចូលក្នុងគុម្ពឫស្សី»:

| ✓ | Khmer | English |
|---|---|---|
`;
const ms1 = rows.MANUSCRIPTS?.[0];
if (ms1) out += `| [ ] | ${cell(ms1.kh)} | ${cell(ms1.en)} |\n`;
out += `\nCompleted clause: **«ទុកជាអន្ទាក់ល្បួងចិត្តលោភលន់របស់អ្នកក្រុងយើង។»** — “…left as a trap to tempt the greed of our own people.”\n`;
for (const [key, title] of SECTIONS) {
  const r = rows[key];
  if (!r) continue;
  out += `\n## ${title} — \`${key}\`\n\n| ✓ | Key | Khmer | English |\n|---|---|---|---|\n`;
  for (const row of r) out += `| [ ] | \`${row.path || '-'}\` | ${cell(row.kh)} | ${cell(row.en)} |\n`;
}
out += `\n## Other\n\n| ✓ | Where | Khmer | English |\n|---|---|---|---|\n| [ ] | \`ScreenOverlays.ts\` pause tab | ម៉ឺនុយ | Menu |\n`;
out += `\n## Notes for the reviewer\n\n- Numbers in the HUD are rendered with Khmer digits (០–៩) via \`toKhmerDigits\`.\n- Dialogue is typed out by grapheme cluster (\`Intl.Segmenter\`), so coeng/subscript stacks never split mid-cluster; please flag any line that still renders oddly.\n- The narration hook \`speak(id)\` fires for every spoken line, so recorded Khmer voice-over can be plugged in later without code changes.\n`;
fs.writeFileSync(path.join(ROOT, 'README_REVIEW.md'), out);
console.log(out.length, 'chars');
