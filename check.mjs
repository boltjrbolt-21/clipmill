// Self-check of the clip-picking and caption-grouping logic: node clipmill/check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const fn = name => src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
const { pick, groups } = new Function(`${fn('pick')}${fn('groups')}return { pick, groups };`)();

// 10 min of quiet audio with 3 loud peaks
const z = new Array(1200).fill(0); z[200] = 5; z[205] = 4.9; z[700] = 4; z[1100] = 3;
const clips = pick(z, 600, 30, 8);
assert.equal(clips.length, 3, 'one clip per separate peak');
for (const c of clips) assert.ok(c.end - c.start === 30 && c.start >= 0 && c.end <= 600);
const sorted = [...clips].sort((a, b) => a.start - b.start);
for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end, 'no overlap');
assert.ok(clips[0].start < 100 && clips[0].end > 100, 'best clip contains the loudest peak');
assert.deepEqual(pick(z, 20, 30, 8), [{ start: 0, end: 20, score: 99 }], 'short video = one clip');

const w = (w, s) => ({ w, s, e: s + 0.3 });
const g = groups([w('one', 0), w('two', .3), w('three', .6), w('four', .9), w('five.', 1.2), w('six', 3)]);
assert.deepEqual(g.map(x => x.words.map(y => y.w).join(' ')), ['one two three', 'four five.', 'six']);
console.log('ok');
