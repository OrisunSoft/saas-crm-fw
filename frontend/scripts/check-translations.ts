// Fails if a text on the screen has no Hindi or Marathi, or if a {value} got lost.
import assert from 'node:assert';
import fs from 'node:fs';
import { translations } from '../src/lib/translations.ts';

const read = (path: string) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const readAll = (folder: string) =>
  (fs.readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('translations.ts'))
    .map((file) => read(`${folder}/${file}`))
    .join('\n');

const TEXT = String.raw`\s*(?:'((?:[^'\\]|\\.)*)'|"([^"]*)")`;
const find = (source: string, before: string) =>
  [...source.matchAll(new RegExp(before + TEXT, 'g'))].map((m) => (m[1] ?? m[2]).replace(/\\'/g, "'"));
const code = (value: string) => value.replace(/_/g, ' ');

const pages = readAll('src');
const server = readAll('../backend/src/routes') + readAll('../backend/src/middleware') + read('../backend/src/server.ts');
const utils = readAll('../backend/src/utils');
const enums = [...read('../saas_master_schema.sql').matchAll(/ENUM\(([^)]*)\)/g)].flatMap((m) =>
  m[1].split(',').map((value) => value.trim().slice(1, -1))
);

const needed = new Set([
  ...find(pages, String.raw`\bt\(`),
  ...find(pages, String.raw`\btCode\(`).map(code),
  // Notifications: "title: isGood ? 'A' : 'B'" has two texts.
  ...find(server + utils, String.raw`\b(?:title|message):`),
  ...find(server + utils, String.raw`\b(?:approved|isGood)\s*\?`),
  ...find(server + utils, String.raw`\b(?:approved|isGood)\s*\?\s*'[^']*'\s*:`),
  ...find(utils, String.raw`remind\(\s*'\w+',`),
  ...find(utils, String.raw`remind\(\s*'\w+', '[^']*',`),
  ...find(server, String.raw`\b(?:error|message):`).filter((text) => !text.includes('\n')),
  ...find(server, String.raw`\.regex\([^\n]*?,`),
  ...find(utils + server, String.raw`\b(?:FaceError|PayrollError)\(`),
  ...enums.map(code),
]);

const missing = [...needed].filter((text) => !translations[text]);
assert.equal(missing.length, 0, `No translation for:\n${missing.join('\n')}`);

const values = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
for (const [text, languages] of Object.entries(translations)) {
  for (const translated of languages) {
    assert(translated.trim(), `Empty translation: ${text}`);
    assert.equal(values(translated), values(text), `Values differ: ${text}`);
  }
}
console.log(`Translation checks passed (${needed.size} texts)`);
