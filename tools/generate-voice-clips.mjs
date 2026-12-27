// Regenerate src/audio/voiceClips.ts from public/audio/voices/manifest.json.
// Usage: node tools/generate-voice-clips.mjs
// Generic clips group by category (manifest order within a category);
// category "dedicated" clips group by passenger label into
// DEDICATED_VOICE_CLIPS (pool4 idea characters, 2 lines each).
import { readFileSync, writeFileSync } from 'node:fs';

const manifest = JSON.parse(
  readFileSync('public/audio/voices/manifest.json', 'utf8'),
);
const CATEGORY_ORDER = [
  'hit', 'sorry', 'scream', 'sheepish', 'driver',
  'help', 'excuse', 'chat', 'announce', 'notice',
];

const clipLiteral = (v) => {
  const parts = [`file: ${JSON.stringify(v.file)}`, `text: ${JSON.stringify(v.text)}`];
  if (v.lang) parts.push(`lang: ${JSON.stringify(v.lang)}`);
  if (v.translation) parts.push(`translation: ${JSON.stringify(v.translation)}`);
  return `    { ${parts.join(', ')} },`;
};

const generic = manifest.voices.filter((v) => v.category !== 'dedicated');
const dedicated = manifest.voices.filter((v) => v.category === 'dedicated');

const out = [
  `// Auto-generated from public/audio/voices/manifest.json (${manifest.voices.length} clips:`,
  `// ${generic.length} generic (Mandarin VoAI, Taigi VoAI Mosa, English VoAI+Gemini,`,
  `// Korean Gemini) + ${dedicated.length} dedicated pool4 lines bound by passenger label).`,
  '// Regenerate with: node tools/generate-voice-clips.mjs — do not hand-edit entries.',
  "import type { VoiceClip } from './SoundEngine';",
  '',
  'export const VOICE_CLIPS: Record<string, readonly VoiceClip[]> = {',
];
for (const category of CATEGORY_ORDER) {
  const clips = generic.filter((v) => v.category === category);
  if (clips.length === 0) continue;
  out.push(`  ${category}: [`);
  for (const v of clips) out.push(clipLiteral(v));
  out.push('  ],');
}
out.push('};', '');
out.push('/** Dedicated lines per pool4 passenger label (2 each, passenger-150..169). */');
out.push('export const DEDICATED_VOICE_CLIPS: Record<string, readonly VoiceClip[]> = {');
const labels = [...new Set(dedicated.map((v) => v.label))];
for (const label of labels) {
  out.push(`  ${JSON.stringify(label)}: [`);
  for (const v of dedicated.filter((d) => d.label === label)) out.push(clipLiteral(v));
  out.push('  ],');
}
out.push('};', '');

writeFileSync('src/audio/voiceClips.ts', out.join('\n'));
console.log(
  `voiceClips.ts: ${generic.length} generic + ${dedicated.length} dedicated ` +
  `(${labels.length} labels)`,
);
