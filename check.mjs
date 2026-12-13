// Self-check of ClipMill's pure logic: node clipmill/check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('./index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts get CRLF
const fn = name => src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
const names = ['pick', 'groups', 'mergeBlocks', 'sentences', 'scoreClip', 'podcastPick', 'keepHooks', 'recovery', 'joinWords', 'retime', 'soundEnd', 'missing', 'runs', 'patchWords', 'spread', 'risky', 'musicLevel', 'musicWindow'];
const { pick, groups, mergeBlocks, sentences, scoreClip, podcastPick, keepHooks, recovery, joinWords, retime, soundEnd, missing, runs, patchWords, spread, risky, musicLevel, musicWindow } =
  new Function(`${names.map(fn).join('')}return { ${names.join(', ')} };`)();

// ---- Audio peaks (unchanged behaviour) ----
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

// ---- Podcast: merging overlapping transcription blocks ----
const merged = mergeBlocks([
  { start: 0, end: 30, words: [w('hello', 1), w('edge', 27), w('same', 27.95)] },
  { start: 26, end: 56, words: [w('edge', 1.05), w('same', 2.05), w('word', 2.5), w('next', 5)] },   // overlap 26–30, cut at 28
]);
assert.deepEqual(merged.map(x => x.w), ['hello', 'edge', 'same', 'word', 'next'], 'overlap merged without duplicates');
assert.deepEqual(merged.map(x => x.s), [1, 27, 27.95, 28.5, 31], 'absolute timestamps kept');

// helper: a sentence spoken from time t at 0.35 s per word
const say = (text, t) => text.split(' ').map((x, i) => ({ w: x, s: t + i * 0.35, e: t + i * 0.35 + 0.3 }));

// ---- Podcast: cuts land on sentence boundaries, within the length limits ----
const talk = [];
for (let t = 0, k = 0; t < 170; t += 6, k++) talk.push(...say(`This is sentence number ${k} and it carries a complete idea.`, t));
const zFlat = new Array(400).fill(0);
const pp = podcastPick(talk, zFlat, 180, 35, 4);
assert.ok(pp.clips.length >= 3, 'several clips proposed');
for (const c of pp.clips) {
  const d = c.end - c.start;
  assert.ok(d >= 24.5 - 0.01 && d <= 45.5 + 0.6, `length within limits (${d.toFixed(1)} s)`);
  for (const x of talk) assert.ok(!(x.s < c.start && x.e > c.start) && !(x.s < c.end && x.e > c.end), 'no word cut in half');
  const firstWord = talk.find(x => x.s >= c.start), lastWord = [...talk].reverse().find(x => x.e <= c.end);
  assert.equal(firstWord.w, 'This', 'starts at a sentence start');
  assert.ok(lastWord.w.endsWith('.'), 'ends at a sentence end');
}
for (let len of [20, 60]) {
  const r = podcastPick(talk, zFlat, 180, len, 3), lo = len === 20 ? 20 : 42, hi = len === 20 ? 26 : 60;
  for (const c of r.clips) assert.ok(c.end - c.start >= lo - 0.01 && c.end - c.start <= hi + 0.6, `length ${len}: ${(c.end - c.start).toFixed(1)} s`);
}

// ---- Podcast: ranking. Key case: a calm, complete answer beats a loud peak with nothing usable said ----
const calm = [
  ...say('Why do most startups fail in their first year?', 5),
  ...say('Most founders build for months before talking to a single customer.', 9),
  ...say('They fall in love with the product instead of the problem.', 14),
  ...say('Then they launch and nobody cares, and the money is gone.', 19),
  ...say('The fix is boring but it works every time.', 24),
  ...say("That's why you should talk to ten customers before you write any code.", 28),
];
const loudBit = [w('Oh!', 64), w('Wow!', 78), w('No', 92), w('way!', 92.4)];   // 64–92.7 s: long enough to be a candidate on its own
const zKey = new Array(300).fill(-0.5); for (let i = 126; i < 190; i++) zKey[i] = 4;   // 63–95 s is very loud
const loudOnly = scoreClip(sentences(loudBit), 4), calmOnly = scoreClip(sentences(calm), -0.5);
assert.ok(calmOnly.score > loudOnly.score + 10, `calm answer (${calmOnly.score}) clearly beats loud peak (${loudOnly.score})`);
const ranked = podcastPick([...calm, ...loudBit], zKey, 120, 35, 3);
assert.ok(ranked.clips[0].start < 10 && ranked.clips[0].end > 30, 'calm complete answer ranked first');
assert.match(ranked.clips[0].why, /question|point|full sentence/, 'a short reason is given');
const loudClip = ranked.clips.find(c => c.start > 60);
assert.ok(!loudClip || loudClip.score < ranked.clips[0].score, 'loud peak without speech ranked below');

// loudness only breaks ties: same words, louder wins by at most 2 points
const sents = sentences(calm);
const quiet = scoreClip(sents, -2).score, loud = scoreClip(sents, 2).score;
assert.ok(loud > quiet && loud - quiet <= 2, 'loudness is a tie-breaker only');
assert.ok(scoreClip(sentences(say('and then he said it was fine and', 0)), 2).score < scoreClip(sents, -2).score, 'mid-thought start loses even when loud');

// impossible speech rate (Whisper looping on a phrase) is penalised, not rewarded
const looped = sentences(Array.from({ length: 120 }, (_, i) => ({ w: i % 6 === 5 ? 'characters.' : 'dangerous', s: i * 0.2, e: i * 0.2 + 0.15 })));
assert.match(scoreClip(looped, 0).why, /garbled/);
assert.ok(scoreClip(looped, 0).score < scoreClip(sents, 0).score, 'garbled transcript ranked below a clean answer');

// not enough speech -> explained error, no silent fallback
assert.match(podcastPick(loudBit, zKey, 120, 35, 3).error, /Not enough speech/);
// ---- hook texts survive a change of clip length / count / mode ----
const olds = [{ start: 100, end: 135, hook: 'A' }, { start: 300, end: 335, hook: '' }, { start: 500, end: 535, hook: 'C' }];
const news = keepHooks(olds, [{ start: 490, end: 550, hook: '' }, { start: 90, end: 150, hook: '' }, { start: 290, end: 350, hook: '' }, { start: 700, end: 760, hook: '' }]);
assert.deepEqual(news.map(n => n.hook), ['C', 'A', '', ''], 'each new clip takes the hook of the old clip it overlaps');
assert.deepEqual(keepHooks([{ start: 0, end: 30, hook: 'X' }], [{ start: 5, end: 25, hook: '' }, { start: 20, end: 40, hook: '' }]).map(n => n.hook), ['X', ''], 'a hook is reused once');

// ---- the language menu really offers Whisper's 99 languages ----
assert.equal(new Set(src.match(/const LANGS = '([^']+)'/)[1].split(' ')).size, 99);
assert.ok(/\[hidden\]\{display:none!important\}/.test(src), 'hidden attribute wins over .btn/.row display');
// ---- every outside host the page contacts is named in the privacy policy (face framing added storage.googleapis.com) ----
const privacy = readFileSync(new URL('./privacy.html', import.meta.url), 'utf8');
for (const host of new Set([...src.matchAll(/https:\/\/([a-z0-9.-]+)\//g)].map(x => x[1])))
  assert.ok(privacy.includes(host.split('.').slice(-2).join('.')), `${host} is not named in privacy.html`);
// ---- after a memory kill (phone), each step falls back one notch and says why ----
assert.equal(recovery('captions', { lite: false }).flag, 'cm_lite', 'captions crash -> light model');
assert.equal(recovery('captions', { lite: true }).flag, 'cm_nocaps', 'crash again with the light model -> captions off');
assert.equal(recovery('render', { small: false }).flag, 'cm_small', 'render crash -> 720p export');
assert.equal(recovery('render', { small: true }).flag, undefined, 'nothing lighter left: advice only');
assert.equal(recovery('podcast', { lite: true }).flag, undefined);
for (const st of ['load', 'podcast', 'captions', 'render']) assert.ok(recovery(st, { lite: true, small: true }).text.length > 40, st + ' explains itself');
assert.equal(recovery('whatever', {}).text, '');
// ---- French elisions and hyphenated forms are shown as one word ----
const jw = joinWords([w('Moscou', 0), w('convoque', .4), w('l', .8), w("'ambassadeur", .9), w('qu', 1.5), w("'aucun", 1.6), w('dit', 2), w('-il', 2.2), w("c'", 2.6), w('est', 2.7), w("'quoted'", 3), w("don't", 3.4)]);
assert.deepEqual(jw.map(x => x.w), ['Moscou', 'convoque', "l'ambassadeur", "qu'aucun", 'dit-il', "c'est", "'quoted'", "don't"]);
assert.ok(jw[2].s === 0.8 && Math.abs(jw[2].e - 1.2) < 1e-9, 'the joined word spans both parts');
// seen in a real export: Whisper heard « aujourd | 'hui » and the caption read AUJOURD 'HUI
assert.deepEqual(joinWords([w("C'est", 0), w('tout', .3), w('pour', .6), w('aujourd', .9), w("'hui.", 1.2), w('quelqu', 2), w("'un", 2.3)]).map(x => x.w), ["C'est", 'tout', 'pour', "aujourd'hui.", "quelqu'un"]);
// ---- editing caption text keeps the timing ----
const base = [w('Musclou', 0), w('convoque', 1), w("l'ambosadeur", 2), w('de', 3), w('France', 4)];
const fixed = retime(base, "Moscou convoque l'ambassadeur de France");
assert.deepEqual(fixed.map(x => [x.w, x.s]), [['Moscou', 0], ['convoque', 1], ["l'ambassadeur", 2], ['de', 3], ['France', 4]], 'a corrected word keeps its own slot');
const split = retime(base, "Moscou convoque l' ambassadeur de France");   // one word became two
assert.deepEqual(split.map(x => x.w), ['Moscou', 'convoque', "l'", 'ambassadeur', 'de', 'France']);
assert.ok(split[2].s === 2 && Math.abs(split[3].e - 2.3) < 1e-9 && split[4].s === 3, 'two words share the slot of the one they replace');
const cut = retime(base, 'convoque de France');
assert.deepEqual(cut.map(x => [x.w, x.s]), [['convoque', 1], ['de', 3], ['France', 4]], 'deleted words leave the others in place');
assert.deepEqual(retime(base, '   '), [], 'emptied text = no captions for this clip');
const added = retime(base, "Musclou convoque vite l'ambosadeur de France");
assert.ok(added[2].w === 'vite' && added[2].s >= 1.3 && added[2].e <= 2 + 1e-9, 'an added word sits in the gap before the next one');
for (const r of [fixed, split, cut, added]) for (let q = 1; q < r.length; q++) assert.ok(r[q].s >= r[q - 1].s, 'words stay in time order');
// ---- a silent tail is left out of the clips ----
const loudThenSilent = [...new Array(67).fill(0.05), ...new Array(70).fill(0.0004)];   // 33.5 s of sound, then 35 s of silence
assert.ok(Math.abs(soundEnd(loudThenSilent, 68.5) - 34.1) < 1e-9, 'ends just after the last sound');
assert.equal(soundEnd(new Array(100).fill(0.05), 50), 50, 'sound to the end: nothing trimmed');
assert.equal(soundEnd(new Array(100).fill(0.001), 50), 50, 'a quiet recording is not mistaken for silence');
assert.deepEqual(pick(new Array(137).fill(0), soundEnd(loudThenSilent, 68.5), 90, 8), [{ start: 0, end: 34.1, score: 99 }], 'whole-video clip stops where the sound stops');
// ---- the word pass can skip whole sentences: the sentence pass catches it, the stretch is redone ----
const sent = (t, s, e) => ({ w: t, s, e });
const segs = [sent('Côté sport, la Ligue des champions.', 0, 3), sent('Paris a fait match nul à Birmingham.', 3, 6), sent('Les Parisiens ont été malmenés.', 6, 9), sent('Paris est déjà qualifié.', 18, 21)];
const skipped = [w('Paris', 18.2), w('est', 18.6), w('déjà', 19), w('qualifié.', 19.5)];   // the word pass returned only the end
const miss = missing(segs, skipped);
assert.deepEqual(miss.map(g => g.s), [0, 3, 6], 'the three skipped sentences are found, the timed one is not');
const st = runs(miss);
assert.equal(st.length, 1, 'neighbouring skipped sentences are redone as one stretch');
assert.ok(st[0].s === 0 && st[0].e === 9 && st[0].w.split(' ').length === 18);
const redo = [...'Côté sport, la Ligue des champions. Paris a fait match nul à Birmingham. Les Parisiens ont été malmenés.'.split(' ').map((x, i) => w(x, i * 0.5))];
const fixed2 = patchWords(skipped, st[0], redo);
assert.equal(fixed2.length, 18 + 4, 'redone words go in, the words already there stay');
assert.equal(fixed2[0].w, 'Côté'); assert.equal(fixed2.at(-1).w, 'qualifié.');
for (let q = 1; q < fixed2.length; q++) assert.ok(fixed2[q].s >= fixed2[q - 1].s, 'time order kept');
const still = patchWords(skipped, st[0], [w('Côté', 0.2)]);   // the redo skipped too: the text is spread over the stretch
assert.equal(still.length, 18 + 4); assert.ok(still[0].s === 0 && Math.abs(still[17].e - 9) < 1e-9);
assert.deepEqual(spread([sent('un deux trois', 0, 3)]).map(x => [x.w, x.s, x.e]), [['un', 0, 1], ['deux', 1, 2], ['trois', 2, 3]]);
assert.deepEqual(missing([sent('Oui.', 0, 1)], []), [], 'one- or two-word sentences are never redone');
assert.equal(runs([sent('a b c', 0, 20), sent('d e f', 20.5, 30)]).length, 2, 'a stretch to redo never goes past 25 s');
// ---- numbers and names are listed for checking ----
const said = 'Les droits télévisés de la Ligue 1, de 2007 à 2022, vont à la chaîne Beansport. Son offre pèse 300 millions. Selon Le Monde, depuis 2004.'.split(' ').map((x, i) => w(x, i * 0.4));
assert.deepEqual(risky(said), ['Ligue', '1', '2007', '2022', 'Beansport', '300', 'Le', 'Monde', '2004'], 'numbers and mid-sentence capitals, once each, in order');
assert.deepEqual(risky([w('Bonjour', 0), w('à', 1), w('tous.', 2), w('Merci', 3)]), [], 'sentence starts and plain words are not flagged');

// ---- background music: lowered under speech, faded out at the end ----
const mQuiet = musicLevel(0.5, 0.001, true, 5, 20), mTalk = musicLevel(0.5, 0.1, true, 5, 20);
assert.ok(mQuiet > 0 && Math.abs(mTalk - mQuiet * 0.5) < 1e-9, 'music drops by half while someone speaks');
assert.equal(musicLevel(0.5, 0.1, false, 5, 20), mQuiet, 'no ducking when the option is off');
assert.ok(musicLevel(1, 0, true, 5, 20) <= 0.7, 'full volume stays below full scale');
assert.equal(musicLevel(0.5, 0, true, 20, 20), 0, 'silent at the very end');
assert.ok(Math.abs(musicLevel(0.5, 0, true, 19.4, 20) - mQuiet * 0.5) < 1e-9, 'half-way through the 1.2 s fade-out');
assert.equal(musicLevel(0, 0, true, 5, 20), 0, 'volume 0 means no music');

// ---- the part of the song used in the clip ----
assert.equal(musicWindow(30, 20, 180), 30, 'the chosen start is kept');
assert.equal(musicWindow(175, 20, 180), 160, 'the window never runs past the end of the song');
assert.equal(musicWindow(-4, 20, 180), 0, 'nor before its start');
assert.equal(musicWindow(12, 35, 25), 0, 'a song shorter than the clip starts at 0 and loops');
console.log('ok');

// ---- Moving the clip preserves edited words, deleted words and new edges ----
const editTools = new Function(fn('rememberCaptionEdit') + fn('captionsForWindow') +
  'return { rememberCaptionEdit, captionsForWindow };')();
const edit = editTools.rememberCaptionEdit([], 10, 20, [w('Corrected', 4), w('Keep', 8)]);
const moved = editTools.captionsForWindow(
  [w('wrong', 1), w('deleted', 2), w('keep', 5), w('new', 8)], edit, 13, 23);
assert.deepEqual(moved.map(x => [x.w, x.s]), [['Corrected', 1], ['Keep', 5], ['new', 8]]);
const restored = editTools.captionsForWindow([w('wrong', 4)], edit, 10, 20);
assert.deepEqual(restored.map(x => [x.w, x.s]), [['Corrected', 4], ['Keep', 8]]);
assert.deepEqual(editTools.captionsForWindow([w('not wanted', 2)], editTools.rememberCaptionEdit([], 10, 20, []), 10, 20), []);
const editedAgain = editTools.rememberCaptionEdit(edit, 13, 23, [w('New correction', 1)]);
assert.deepEqual(editTools.captionsForWindow([], editedAgain, 10, 20).map(x => x.w), ['New correction']);
console.log('Caption edit persistence checks passed.');

// ---- A ◀/▶ shift transcribes only the new edge; a newer shift drops the calls still queued ----
// seen in review: every 3 s shift of an edited clip re-transcribed the whole clip (about 22 s each with WebGPU), and the
// transcriptions of older clicks kept their place in the model's queue ahead of the one that mattered
{
const speech = Array.from({ length: 300 }, (_, i) => ({ w: `mot${i}`, s: i * 0.5, e: i * 0.5 + 0.4 }));
const spoken = (s, e) => speech.filter(x => (x.s + x.e) / 2 >= s && (x.s + x.e) / 2 < e);
let asked = [], jitter = -0.06, lang = 'fr';
const heardTools = new Function('transcribe', '$', fn('joinHeard') + fn('within') + src.match(/const CTX = \d+;/)[0] + '\nasync ' + fn('hear') +
  'return { hear, joinHeard, within };')(async ({ start, end }) => {   // a fake Whisper whose timings vary between runs
  asked.push([start, end]);
  return spoken(start, end).map(x => ({ w: x.w, s: x.s - start + jitter, e: x.e - start + jitter }));
}, () => ({ value: lang }));
const CTX = +src.match(/const CTX = (\d+);/)[1], yes = () => true, texts = (h, s, e) => heardTools.within(h.words, s, e).map(x => x.w);
const shiftTo = async (h, s, e) => { asked = []; return heardTools.hear(h, s, e, yes); };
let heard = await shiftTo(null, 34, 69);
assert.deepEqual(asked, [[34, 69]]);
jitter = 0.06;   // the new edge times words the other way: the word on the seam has one timing each side of the middle
heard = await shiftTo(heard, 31, 66);
assert.deepEqual(asked, [[31, 34 + CTX]], 'shifting back 3 s transcribes those 3 s and the CTX s it knows next to them, not the whole clip');
assert.deepEqual(texts(heard, 31, 66), spoken(31, 66).map(x => x.w), 'every word once, in order, across the seam');
// still the other way from the first run, which heard 66-69 s
heard = await shiftTo(heard, 37, 72);
assert.deepEqual(asked, [[69 - CTX, 72]], 'shifting forward past what was heard transcribes only the new end');
assert.deepEqual(texts(heard, 37, 72), spoken(37, 72).map(x => x.w));
heard = await shiftTo(heard, 34, 69);
assert.deepEqual(asked, [], 'a window already heard is not transcribed again');
lang = 'en'; await shiftTo(heard, 34, 69); lang = 'fr';
assert.deepEqual(asked, [[34, 69]], 'another language is heard again');
await shiftTo(heard, 150, 185);
assert.deepEqual(asked, [[150, 185]], 'a window that shares nothing is transcribed whole');
// a fix and a deletion keep their source time on the shifted clip; the new edge shows up
heard = await shiftTo(null, 34, 69);
const fixed = heardTools.within(heard.words, 34, 69).flatMap(x => x.w === 'mot80' ? [{ ...x, w: 'ZORGLUB' }] : x.w === 'mot90' ? [] : [x]);
const edits = editTools.rememberCaptionEdit([], 34, 69, fixed);
heard = await shiftTo(heard, 37, 72);
const shown = editTools.captionsForWindow(heardTools.within(heard.words, 37, 72), edits, 37, 72);
assert.ok(Math.abs(shown.find(x => x.w === 'ZORGLUB').s + 37 - 40) < 0.1, 'the fix stays where it was said');
assert.ok(!shown.some(x => x.w === 'mot90' || x.w === 'mot80'), 'the deleted and the replaced word stay gone');
assert.deepEqual(shown.map(x => x.w), spoken(37, 72).map(x => x.w).filter(w => w !== 'mot90').map(w => w === 'mot80' ? 'ZORGLUB' : w));
// the model's queue: a call whose clip moved again before its turn never runs
const queue = new Function('let asrLock = Promise.resolve(); const alive = () => {}; const $ = () => ({ value: "fr" }); const ran = [];' +
  'const asrNow = async (t, audio) => { ran.push(audio); await new Promise(r => setTimeout(r, 5)); return [audio]; };' + fn('asrRaw') + 'return { asrRaw, ran };')();
let click = 1;
const running = queue.asrRaw(null, 'a', 'word', 'fr', () => click === 1);
const outdated = queue.asrRaw(null, 'b', 'word', 'fr', () => click === 1);
const latest = queue.asrRaw(null, 'c', 'word', 'fr', () => click === 2);
await new Promise(r => setTimeout(r, 1));   // 'a' is running
click = 2;   // the clip moved again while 'b' waited its turn
assert.deepEqual(await running, ['a'], 'a call already running finishes');
await assert.rejects(outdated, /superseded/);
assert.deepEqual(await latest, ['c']);
assert.deepEqual(queue.ran, ['a', 'c'], 'the outdated call never ran');
// a shift (wordsP reset) makes the clip's running job unwanted, so its queued calls are dropped and its words ignored
let wantedNow, finish;
const ensureWords = new Function('hear', 'captionsForWindow', 'within', 'let gen = 0; const crumb = () => {}, uncrumb = () => {}, captionsFailed = () => {}, captionsBack = () => {};' +
  fn('ensureWords') + 'return ensureWords;')((h, s, e, wanted) => { wantedNow = wanted; return new Promise(r => finish = r); }, (w) => w, (w) => w);
const clip = { start: 10, end: 45 }, job = ensureWords(clip);
assert.equal(ensureWords(clip), job, 'one job per window');
assert.ok(wantedNow());
clip.words = clip.wordsP = null;   // what a ◀/▶ click does
assert.ok(!wantedNow(), 'the old window is no longer wanted');
finish({ words: ['late'] });
assert.equal(await job, null); assert.equal(clip.words, null, 'late words of the old window are not shown');
console.log('Shift transcription checks passed.');
}

// ---- Captions that cannot be written say so on the clip, with a retry and the export without captions ----
// seen on a profile whose caption model could not be downloaded (Hugging Face unreachable): ✎ Captions showed
// « … writing » for a second, then went back to normal with no message, and the preview kept « writing captions… »
{
  const told = [];
  const ensureWords = new Function('hear', 'let gen = 0; const crumb = () => {}, uncrumb = () => {}, within = w => w, captionsForWindow = w => w;' +
    'const captionsFailed = (m, e) => told.push(["failed", e.message]), captionsBack = m => told.push(["back"]);' +
    'const told = arguments[1];' + fn('ensureWords') + 'return ensureWords;');
  let fail = true;
  const words = ensureWords(async () => { if (fail) throw new Error('Failed to fetch'); return { words: ['ok'] }; }, told);
  const clip = { start: 0, end: 20 };
  await assert.rejects(words(clip), /Failed to fetch/);
  assert.deepEqual(told, [['failed', 'Failed to fetch']], 'a failed download is told to the clip');
  assert.equal(clip.wordsP, null, 'and the next click tries again');
  await assert.rejects(words(clip), /Failed to fetch/);
  assert.equal(told.length, 2, 'every failed try is told, not only the first');
  fail = false; assert.deepEqual(await words(clip), ['ok']);
  assert.deepEqual(told.at(-1), ['back'], 'captions written after all clear the note');
  // a job that a ◀/▶ click made outdated failed nothing: it is not told
  let reject; const moving = { start: 0, end: 20 };
  const old = ensureWords(() => new Promise((_, r) => reject = r), told)(moving);
  moving.words = moving.wordsP = null; reject(new Error('superseded'));
  await assert.rejects(old, /superseded/);
  assert.equal(told.length, 3, 'a superseded job is not a failure');

  const el = (text = '') => ({ textContent: text, hidden: true });
  const ui = (msg = '') => { const parts = { '.msg': el(msg), 'button[data-a=edit]': el('… writing'), '.exportNoCaps': el() }; return { isConnected: true, parts, querySelector: q => parts[q] }; };
  const note = new Function('asrP', 'const console = { warn() {} };' + src.match(/const NO_CAPS = .*;/)[0] + fn('captionsFailed') + fn('captionsBack') + 'return { captionsFailed, captionsBack };');
  const offline = note(null), li = ui(), m = { li };
  offline.captionsFailed(m, new Error('Failed to fetch'));
  assert.match(li.parts['.msg'].textContent, /^Captions are unavailable: the caption model did not download.*Retry, or export without captions\.$/);
  assert.equal(li.parts['button[data-a=edit]'].textContent, '↻ Retry captions', 'the captions button becomes the retry');
  assert.equal(li.parts['.exportNoCaps'].hidden, false, 'the export without captions is offered');
  offline.captionsBack(m);
  assert.deepEqual([li.parts['.msg'].textContent, li.parts['button[data-a=edit]'].textContent, li.parts['.exportNoCaps'].hidden], ['', '✎ Captions', true]);
  const busyLi = ui('Changed since the last export. Export again.');
  offline.captionsBack({ li: busyLi });
  assert.equal(busyLi.parts['.msg'].textContent, 'Changed since the last export. Export again.', 'other notes stay');
  const loaded = note({}), li2 = ui(); loaded.captionsFailed({ li: li2 }, new Error('boom'));
  assert.match(li2.parts['.msg'].textContent, /the transcription failed/, 'a model that loaded but failed is not called a download problem');
  offline.captionsFailed({ li: { ...ui(), isConnected: false } }, new Error('x'));   // a clip of a file closed since: nothing to tell
  console.log('Caption failure note checks passed.');
}

// ---- A video whose picture the browser cannot draw, and a refused share sheet, are said instead of silent ----
{
  // seen: a ProRes .mov in Chrome (sound read, picture not) gave a "Done ✓" export of one frozen frame, and it was counted
  const noPicture = new Function('return ' + src.match(/const noPicture = (.*);/)[1])();
  assert.equal(noPicture({ readyState: 4, videoWidth: 0 }), true, 'sound only: no picture');
  assert.equal(noPicture({ readyState: 4, videoWidth: 1920 }), false);
  assert.equal(noPicture({ readyState: 0, videoWidth: 0 }), false, 'not loaded yet (iOS before a tap) is not "no picture"');
  assert.match(src, /async function exportClip[\s\S]*?if \(noPicture\(rv\)\)[\s\S]*?usedToday\(\) >= CFG\.freePerDay[\s\S]*?showSaveFilePicker/, 'refused before the quota and the save dialog');
  // seen in the phone path: a refused share (NotAllowedError, which iOS gives on repeated shares) left « Done ✓ Tap Save / Share »
  const shareWith = share => new Function('navigator', src.match(/const SHARE_FAILED = .*;/)[0] + fn('shareClip') + 'return shareClip;')({ share });
  const note = () => { const el = { textContent: 'Done ✓ Tap Save / Share' }; return { el, li: { querySelector: () => el } }; };
  let opened = false; const ok = note();
  const pending = shareWith(async d => { opened = d.files.length === 1; })({ file: 'clip' }, ok.li);
  assert.ok(opened, 'the sheet is asked for inside the tap, before anything is awaited');
  await pending; assert.equal(ok.el.textContent, 'Done ✓ Tap Save / Share');
  const refused = note(); await shareWith(async () => { throw new DOMException('refused', 'NotAllowedError'); })({ file: 'clip' }, refused.li);
  assert.match(refused.el.textContent, /did not open.*Download/, 'a refusal points to the download link');
  const cancelled = note(); await shareWith(async () => { throw new DOMException('closed', 'AbortError'); })({ file: 'clip' }, cancelled.li);
  assert.equal(cancelled.el.textContent, 'Done ✓ Tap Save / Share', 'closing the sheet is not an error');
  console.log('Picture and share checks passed.');
}

// ---- Face framing uses the same normalized target for preview and export ----
const framingTools = new Function(fn('faceFocus') + fn('focusAt') + 'return { faceFocus, focusAt };')();
assert.equal(framingTools.faceFocus(960, 1920, 1080, 1080, 1920), 0.5);
assert.equal(framingTools.faceFocus(100, 1920, 1080, 1080, 1920), 0);
assert.equal(framingTools.faceFocus(1850, 1920, 1080, 1080, 1920), 1);
const points = [{t: 0, x: 0.2}, {t: 1, x: 0.8}];
assert.equal(framingTools.focusAt(points, 0.5, 0.3), 0.5);
assert.equal(framingTools.focusAt(points, 7, 0.3), 0.3);
assert.equal(framingTools.focusAt([], 0, 0.25), 0.25);
console.log('Face framing checks passed.');

// ---- The same spoken passage may be shifted across the ownership seam in both chunks ----
const mergeSentenceBlocks = new Function(fn('mergeSentenceBlocks') + 'return mergeSentenceBlocks;')();
const seam = [
  { start: 0, end: 30, words: [{w:'One sentence before.',s:24,e:26},{w:'Une phrase gardée.',s:28.2,e:30}] },
  { start: 26, end: 56, words: [{w:'Une phrase gardée.',s:1.75,e:4.7},{w:'One sentence after.',s:5,e:7}] }
];
assert.deepEqual(mergeBlocks(seam).map(x=>x.w), ['One sentence before.', 'One sentence after.']);
assert.deepEqual(mergeSentenceBlocks(seam).map(x=>x.w), ['One sentence before.', 'Une phrase gardée.', 'One sentence after.']);
const duplicate = [
  { start: 0, end: 30, words: [{w:'Mêmes mots.',s:27.5,e:30}] },
  { start: 26, end: 56, words: [{w:'MÊMES MOTS',s:2.1,e:4.7},{w:'Après.',s:5,e:6}] }
];
assert.deepEqual(mergeSentenceBlocks(duplicate).map(x=>x.w), ['Mêmes mots.', 'Après.']);
const onlyEdge = [{ start: 0, end: 30, words: [{w:'Visible in one chunk.',s:28.4,e:30}] },
  { start: 26, end: 56, words: [] }];
assert.equal(mergeSentenceBlocks(onlyEdge)[0].w, 'Visible in one chunk.');
const { withStall, alive } = new Function('let lastSign = 0; const alive = () => { lastSign = Date.now(); };' + fn('withStall') + 'return { withStall, alive };')();
assert.equal(await withStall(Promise.resolve('ready'), 20, 'timeout'), 'ready');
await assert.rejects(withStall(new Promise(() => {}), 8, 'timeout'), /timeout/);
await assert.rejects(withStall(Promise.reject(new Error('offline')), 20, 'timeout'), /offline/);
// seen on a real first export: the caption model downloaded for more than 60 s and the export gave up mid-download.
// Work that keeps moving (download progress, transcribed blocks) runs past the limit; only a stall stops it.
const slowButMoving = new Promise(res => { let n = 0; const t = setInterval(() => { alive(); if (++n === 15) { clearInterval(t); res('done'); } }, 20); });
assert.equal(await withStall(slowButMoving, 150, 'timeout'), 'done', 'over 300 ms of steady progress outlasts a 150 ms stall limit');
console.log('Transcript seam and caption deadline checks passed.');
