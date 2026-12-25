// Self-check of ClipMill's pure logic: node clipmill/check.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('./index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts get CRLF
globalThis.T = new Function('FR', src.match(/const T = .*;/)[0] + 'return T;')({});   // the page's own texts, in English
const fn = name => src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
const names = ['pick', 'groups', 'sentences', 'scoreClip', 'podcastPick', 'keepHooks', 'recovery', 'joinWords', 'retime', 'soundEnd', 'missing', 'runs', 'patchWords', 'spread', 'risky', 'musicLevel', 'musicWindow', 'editSpan', 'trim', 'knownSentences', 'mixDown', 'musicCurve', 'says', 'toPause', 'spoken'];
const { pick, groups, sentences, scoreClip, podcastPick, keepHooks, recovery, joinWords, retime, soundEnd, missing, runs, patchWords, spread, risky, musicLevel, musicWindow, editSpan, trim, knownSentences, mixDown, musicCurve, says, toPause, spoken } =
  new Function(`${src.match(/const SHORTEST = .*;/)[0]}${src.match(/const REACH = [^;]*;/)[0]}\n${names.map(fn).join('')}return { ${names.join(', ')} };`)();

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

// ---- words heard in overlapping blocks: one timed on either side of the middle by the two blocks is neither lost nor doubled ----
const constant = name => src.match(new RegExp(`const ${name} = [\\s\\S]*?;\\n`))[0];
const joinBlocks = new Function(fn('joinHeard') + constant('joinBlocks') + 'return joinBlocks;')();
const merged = joinBlocks([
  { start: 0, end: 20, words: [w('hello', 1), w('edge', 17.8), w('same', 18.45), w('no', 19), w('no', 19.4)] },
  { start: 17, end: 37, words: [w('edge', .85), w('same', 1.3), w('no', 2), w('no', 2.4), w('next', 5)] },   // overlap 17-20, middle 18.5
]);
assert.deepEqual(merged.map(x => x.w), ['hello', 'edge', 'same', 'no', 'no', 'next'], 'overlap joined without a loss or a double');
assert.equal(merged.at(-1).s, 22, 'absolute timestamps kept');
const twice = joinBlocks([{ start: 0, end: 20, words: [w('non', 18), w('non', 18.4), w('non', 18.8)] }, { start: 17, end: 37, words: [w('non', 1.02), w('non', 1.42), w('non', 1.82), w('voilà', 3)] }]);
assert.equal(twice.length, 4, 'a word said three times in a row stays three times');
const oneSide = joinBlocks([{ start: 0, end: 20, words: [w('voiture', 16.5), w('électrique', 18.6)] }, { start: 17, end: 37, words: [w('le', 3.2), w('groupe', 3.6)] }]);
assert.deepEqual(oneSide.map(x => x.w), ['voiture', 'électrique', 'le', 'groupe'], 'a word only one block heard, past the middle of the overlap, is kept');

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

// French words with accents: found when they are there, not inside another word
assert.ok(says('vérité', 'la vérité, la voilà') && says('la clé', 'voilà la clé.') && says('ton', 'ton avis') && says('vous', 'et vous ?'));
assert.ok(!says('ton|tes', 'le béton des fêtes, vous êtes là') && !says('or', 'décor'));

assert.match(fn('asrNow'), /no_repeat_ngram_size: 10/, 'the model cannot loop on a phrase');
// ---- sounds are not captions ----
const heardAs = t => spoken(t.split('|').map((x, i) => ({ w: x, s: i, e: i + 1 }))).map(x => x.w).join(' ');
assert.equal(heardAs('[Music]'), ''); assert.equal(heardAs('Salut|(upbeat|music)|à|tous.|♪'), 'Salut à tous.');
assert.equal(heardAs('[Musique] Bonjour.|590|%|(sans fin|le|prix'), 'Bonjour. 590 % (sans fin le prix', 'speech is kept, an open bracket too');

// ---- a clip's edges go to a pause, outwards only ----
{
  const rate = 16000, talk = new Float32Array(20 * rate).map((_, i) => 0.3 * Math.sin(i / 5)), hush = (a, b) => talk.fill(0, a * rate, b * rate);
  hush(4, 4.1); hush(3, 3.5); hush(11, 11.6);
  const from = toPause(talk, 5, -1), to = toPause(talk, 10, 1), near = (a, b) => Math.abs(a - b) < 0.05;
  assert.ok(near(from, 3.34), 'starts just before the voice, after the longest pause: ' + from);
  assert.ok(near(to, 11.16), 'ends just after the voice: ' + to);
  assert.equal(toPause(talk, 15, 1), 15, 'no pause in reach: the cut does not move');
  assert.ok(toPause(talk, 0, -1) === 0 && toPause(talk, 20, 1) === 20, 'nothing past the ends of the sound');
}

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
  if (host !== 'boltjrbolt-21.github.io') assert.ok(privacy.includes(host.split('.').slice(-2).join('.')), `${host} is not named in privacy.html`);
// ---- after a memory kill (phone), each step falls back one notch and says why ----
assert.equal(recovery('captions', { lite: false }).flag, 'cm_light', 'captions crash -> light model');
assert.equal(recovery('captions', { lite: true }).flag, 'cm_nocaps', 'crash again with the light model -> captions off');
assert.equal(recovery('captions', { best: true }).flag, 'cm_best', 'crash with the precise model -> the standard one, not the light one');
assert.equal(recovery('render', { small: false, touch: true }).flag, 'cm_720', 'render crash on a phone -> 720p export');
assert.equal(recovery('render', { small: false }).flag, undefined, 'a computer keeps 1080p');
assert.equal(recovery('render', { small: true, touch: true }).flag, undefined, 'nothing lighter left: advice only');
assert.equal(recovery('podcast', { lite: true }).flag, undefined);
assert.equal(recovery('fast', {}).flag, 'cm_slow', 'fast export crash -> real-time recording');
for (const st of ['load', 'podcast', 'captions', 'fast', 'render']) assert.ok(recovery(st, { lite: true, small: true }).text.length > 40, st + ' explains itself');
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
// seen in an export: words typed back between two words that touch had no time on screen, so they were missing from the clip
const touching = [{ w: 'devant', s: 0, e: .5 }, { w: 'hier', s: .5, e: 1 }];
const typed = retime(touching, 'devant quarante mille personnes hier'), ahead = retime(touching, 'juste devant hier');
for (const x of [...typed, ...ahead]) assert.ok(x.e - x.s > 0.1, `« ${x.w} » is on screen`);
assert.deepEqual([typed.at(-1), ahead.at(-1)].map(x => x.s), [.5, .5], 'the next words keep their time');
assert.equal(touching[0].s, 0, 'the heard words are not changed');
for (const r of [fixed, split, cut, added, typed, ahead]) for (let q = 1; q < r.length; q++) assert.ok(r[q].s >= r[q - 1].s, 'words stay in time order');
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
// one fix used to freeze the whole clip as edited, with the words its edges cut: moved, the clip then showed « Mon » for « Monaco »
{
  const m = { start: 10, end: 20, base: [w('Mon', 0), w('gagne', 4), w('enf', 9.7)] };
  m.words = retime(m.base, 'Mon perd enf');
  const moved = editTools.captionsForWindow([w('Monaco', 2.9), w('gagne', 7), w('enfin', 9.6)], editTools.rememberCaptionEdit([], m.start, m.end, m.words, ...editSpan(m)), 7, 17);
  assert.deepEqual(moved.map(x => x.w), ['Monaco', 'perd', 'enfin'].slice(0, 2).concat(moved.length > 2 ? ['enfin'] : []), 'the fix stays, the cut word is heard whole');
  m.words = retime(m.base, 'Monaco gagne enf');
  assert.equal(editSpan(m)[0], 10, 'a first word that was corrected is part of the edit');
}
// a word added after the first one shares its slot: it was dropped as soon as the clip was moved
{
  const m = { start: 10, end: 20, base: [w('le', 0), w('chat', .2), w('dort', .6)].map((x, i, a) => ({ ...x, e: a[i + 1]?.s ?? 1 })) };
  m.words = retime(m.base, 'le petit chat dort');
  const heard = m.base.map(x => ({ ...x, s: x.s + 3, e: x.e + 3 }));
  assert.equal(editTools.captionsForWindow(heard, editTools.rememberCaptionEdit([], m.start, m.end, m.words, ...editSpan(m)), 7, 17).map(x => x.w).join(' '), 'le petit chat dort');
}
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
const queue = new Function('let asrP = {}, asrLock = Promise.resolve(); const alive = () => {}; const $ = () => ({ value: "fr" }); const ran = [];' +
  'const asrNow = async (t, audio) => { ran.push(audio); if (audio === "dead") throw new Error("device is lost"); await new Promise(r => setTimeout(r, 5)); return [audio]; };' + fn('asrRaw') + 'return { asrRaw, ran, get asrP() { return asrP; } };')();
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
assert.ok(queue.asrP, 'a dropped call does not unload the model');
let freed = false; await assert.rejects(queue.asrRaw({ dispose: async () => { freed = true; } }, 'dead', 'word', 'fr'), /lost/);
assert.ok(queue.asrP === null && freed, 'a model that breaks is loaded anew at the next try (seen: Retry could never work again)');
// a shift (wordsP reset) makes the clip's running job unwanted, so its queued calls are dropped and its words ignored
let wantedNow, finish;
const ensureWords = new Function('hear', 'captionsForWindow', 'within', 'let gen = 0; const crumb = () => {}, crumbNow = () => {}, uncrumb = () => {}, moments = { includes: m => !m.gone }, captionsFailed = () => {}, captionsBack = () => {};' +
  fn('ensureWords') + 'return ensureWords;')((h, s, e, wanted) => { wantedNow = wanted; return new Promise(r => finish = r); }, (w) => w, (w) => w);
const clip = { start: 10, end: 45 }, job = ensureWords(clip);
assert.equal(ensureWords(clip), job, 'one job per window');
assert.ok(wantedNow());
clip.gone = true; assert.ok(!wantedNow(), 'nor is a clip that left the list (new length or count)'); clip.gone = false;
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
  const ensureWords = new Function('hear', 'let gen = 0; const crumb = () => {}, crumbNow = () => {}, uncrumb = () => {}, moments = { includes: () => true }, within = w => w, captionsForWindow = w => w;' +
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
  const note = new Function('const console = { warn() {} };' + src.match(/const NO_CAPS = .*;/)[0] + src.match(/const EDIT = .*;/)[0] + fn('captionsFailed') + fn('captionsBack') + 'return { captionsFailed, captionsBack };');
  const offline = note(), li = ui(), noModel = Object.assign(new Error('Failed to fetch'), { download: true }), m = { li };
  offline.captionsFailed(m, noModel);
  assert.match(li.parts['.msg'].textContent, /^Captions are unavailable: the caption model did not download.*Retry, or export without captions\.$/);
  assert.equal(li.parts['button[data-a=edit]'].textContent, '↻ Retry captions', 'the captions button becomes the retry');
  assert.equal(li.parts['.exportNoCaps'].hidden, false, 'the export without captions is offered');
  offline.captionsBack(m);
  assert.deepEqual([li.parts['.msg'].textContent, li.parts['button[data-a=edit]'].textContent, li.parts['.exportNoCaps'].hidden], ['', '✎ Captions', true]);
  const busyLi = ui('Changed since the last export. Export again.');
  offline.captionsBack({ li: busyLi });
  assert.equal(busyLi.parts['.msg'].textContent, 'Changed since the last export. Export again.', 'other notes stay');
  const li2 = ui(); offline.captionsFailed({ li: li2 }, new Error('boom'));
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

// ---- A computer that sleeps during a long analysis has not stalled ----
{
  let now = 0;
  const slept = new Function('Date', 'let lastSign = 0; const alive = () => { lastSign = Date.now(); };' + fn('withStall') + 'return withStall;')({ now: () => now });
  const job = slept(new Promise(r => setTimeout(r, 60, 'done')), 60, 'stalled'); setTimeout(() => now = 6e5, 20);   // the clock jumps 10 min
  assert.equal(await job, 'done');
}

// ---- Clips rebuilt by a new length or count keep the corrections and what was heard, not only the hook ----
{
  const old = { start: 50, end: 85, hook: '', captionEdits: [{ start: 52, end: 54, words: [] }], heard: { lang: 'fr' } };
  const [same, other] = keepHooks([old], [{ start: 50, end: 85, hook: '' }, { start: 200, end: 235, hook: '' }]);
  assert.ok(same.captionEdits === old.captionEdits && same.heard === old.heard && !other.captionEdits);
}

// ---- Podcast analysis: a stopped or failed one goes on from where it was; the sentences it heard are reused by the clips ----
{
  const heardAt = []; let failAt = -1;
  const run = new Function('asrRaw', 'pcm', 'SR', 'dur', 'const asr = async () => 0, withStall = p => p, CAPTION_WAIT = 0, mergeSentenceBlocks = b => b;' +
    'let heardBlocks = { key: "", blocks: [] };' + src.match(/const BLOCK = \d+, OVERLAP = \d+;/)[0] + '\nasync ' + fn('transcribeAll') + 'return transcribeAll;')(
    async (t, audio) => { if (heardAt.length === failAt) { failAt = -1; throw new Error('boom'); } heardAt.push(audio[0]); await new Promise(r => setTimeout(r, 1)); return []; },
    Float32Array.from({ length: 100 }, (_, i) => i), 1, 100);
  failAt = 2; await assert.rejects(run({ key: 'a|fr' }, () => {}), /boom/);
  assert.deepEqual((await run({ key: 'a|fr' }, () => {})).map(b => [b.start, b.end]), [[0, 30], [26, 56], [52, 82], [78, 100]]);
  assert.deepEqual(heardAt, [0, 26, 52, 78], 'each block is transcribed once, failure or not');
  heardAt.length = 0;
  const first = { key: 'b|fr' }, stopped = run(first, () => {}); setTimeout(() => first.cancelled = true); await assert.rejects(stopped, /cancelled/);
  assert.equal((await run({ key: 'b|fr' }, () => {})).length, 4, 'started again after Cancel');
  const both = [run({ key: 'c|en' }, () => {}), run({ key: 'c|en' }, () => {})];   // restarted before the stopped one gave its last block back
  assert.deepEqual((await both[1]).map(b => b.start), [0, 26, 52, 78], 'no block twice, none missing'); await both[0];
  const segs = [{ w: 'Un.', s: 10, e: 14 }, { w: 'Deux.', s: 14, e: 19 }, { w: 'Trois.', s: 19, e: 25 }];
  assert.deepEqual(knownSentences(segs, 9.8, 19.2).map(g => [g.w, +g.s.toFixed(2), +g.e.toFixed(2)]), [['Un.', .2, 4.2], ['Deux.', 4.2, 9.2]]);
  assert.equal(knownSentences(segs, 12, 25), null, 'a sentence cut by the edge: the stretch is heard again');
}

// ---- Captions follow the voice: the group that has started wins over the 0.25 s hold of the one before ----
{
  const line = src.match(/const g = caps\?\.find\w*\(.*?\);/)[0], at = new Function('caps', 't', line + 'return g;');
  const caps = [{ s: 0, e: 1, k: 'a' }, { s: 1, e: 2, k: 'b' }, { s: 3, e: 4, k: 'c' }];
  assert.deepEqual([.9, 1.01, 2.2, 2.4, 3].map(t => at(caps, t)?.k), ['a', 'b', 'b', undefined, 'c']);
}

// ---- Fast export: sound, music level and frame rate ----
{
  const clipRate = new Function(constant('clipRate') + 'return clipRate;')();
  assert.deepEqual([24, 25, 30, 50, 60, 120, 12, 5].map(clipRate), [24, 25, 30, 25, 30, 30, 30, 30]);
  assert.ok(Math.abs(clipRate(59.94) - 29.97) < 1e-9);
  const out = new Float32Array(4); mixDown({ numberOfChannels: 2, getChannelData: c => [[1, 1, 1], [0, 0.5, 1]][c] }, 1, 3, out, 1);
  assert.deepEqual([...out], [0, .75, 1, 0], 'both channels count (one speaker on each side)');
  const voice = new Float32Array(10 * 1000); voice.fill(.2, 4000, 6000);   // 10 s at 1 kHz, someone speaks from 4 to 6 s
  const curve = musicCurve(voice, 1000, .5, true, 10), v = t => curve[Math.round(t * 60)];
  assert.ok(Math.abs(v(3.9) - .35) < .01 && Math.abs(v(5.9) - .175) < .01 && v(8) > .33 && curve.at(-1) < .02, 'in, lowered under speech, back, faded out');
  assert.match(src, /renderFast\([\s\S]*?if \(!data\) \{[\s\S]*?new MediaRecorder/, 'the real-time recording stays behind the fast export');
}

// ---- Export all into a folder never overwrites an earlier clip; a hook without spaces wraps ----
{
  const there = ['a.mp4', 'a (2).mp4'], freeName = new Function('async ' + fn('freeName') + 'return freeName;')();
  const dir = { getFileHandle: async n => { if (!there.includes(n)) throw new DOMException('', 'NotFoundError'); } };
  assert.deepEqual([await freeName(dir, 'a.mp4'), await freeName(dir, 'b.mp4')], ['a (3).mp4', 'b.mp4']);
  const wrap = new Function('window', fn('wrap') + 'return wrap;')({ Intl }), c = { measureText: t => ({ width: [...t].length }) };
  assert.deepEqual(wrap(c, 'one two three', 8), ['one two', 'three']); assert.deepEqual(wrap(c, 'これは空白のない長い見出し', 5), ['これは空白', 'のない長い', '見出し']);
}

// ---- Reading the sound in pieces: holes and a late start keep their place ----
{
  const calls = [];
  const MB = { EncodedPacketSink: class { constructor(t) { this.t = t; } async *packets() { yield* this.t.list; } async getPacket() { return null; } }, BufferTarget: class {},
    WavOutputFormat: class {}, WebMOutputFormat: class {}, Mp4OutputFormat: class {}, EncodedAudioPacketSource: class { async add(p) { calls.at(-1).push(p); } },
    Output: class { constructor() { this.target = { buffer: calls.push([]) - 1 }; } addAudioTrack() {} async start() {} async finalize() {} } };
  class OfflineAudioContext { async decodeAudioData(i) { return { length: calls[i].length * 100, getChannelData: () => [] }; } }   // each packet = 0.1 s at 1 kHz
  const pieces = new Function('OfflineAudioContext', 'const playerZero = async i => i.zero;' + 'async ' + src.match(/function\* soundPieces\([\s\S]*?\n}\n/)[0] + 'return soundPieces;')(OfflineAudioContext);
  const packet = (timestamp, duration = .1) => ({ timestamp, duration, clone: o => ({ ...o }) });
  const read = async (list, zero = 0, to = 1e3) => { const r = []; for await (const p of pieces(MB, { zero }, { list, getCodec: async () => 'aac', getDecoderConfig: async () => ({}) }, 0, to, 1000)) r.push([p.at, p.z - p.a]); return r; };
  const run = (from, n) => Array.from({ length: n }, (_, i) => packet(from + i * .1));
  assert.deepEqual(await read(run(0, 10)), [[0, 1000]]);
  assert.deepEqual(await read(run(1.5, 10)), [[1500, 1000]], 'sound that starts 1.5 s after the picture stays 1.5 s late');
  assert.deepEqual(await read([...run(0, 9), packet(.9, .5), ...run(1.4, 10)]), [[0, 1000], [1400, 1000]], 'a hole (one packet lasting too long) does not pull the rest forward');
  const long = await read(run(0, 3000));   // 300 s: pieces of 2 min, each one going on exactly where the last one stopped
  assert.equal(long.length, 3); for (let i = 1; i < 3; i++) assert.equal(long[i][0], long[i - 1][0] + long[i - 1][1]);
  assert.equal(long[2][0] + long[2][1], 300000);
  assert.deepEqual(await read(run(0, 100), 0, 4), [[0, 4000]], 'nothing past the end asked for');
  console.log('Fast export and sound reading checks passed.');
}

// ---- Offline copy and store: seen in review ----
{
  const sw = readFileSync(new URL('./sw.js', import.meta.url), 'utf8'), pwa = readFileSync(new URL('./pwa.js', import.meta.url), 'utf8');
  const keep = new Function('CACHE', 'return ' + sw.match(/ks\.filter\((k => .*?)\)\.map/)[1])('clipmill-v2');
  assert.deepEqual(['clipmill-v1', 'clipmill-v2', 'transformers-cache', 'other-tool'].filter(keep), ['clipmill-v1'], 'an update never deletes the downloaded caption model');
  const play = new Function('document', 'location', 'URLSearchParams', pwa.match(/let inPlay = (.*);/)[0] + 'return inPlay;');
  assert.deepEqual(['android-app://com.google.android.googlequicksearchbox/', 'android-app://io.github.boltjrbolt21.clipmill/', ''].map(referrer => play({ referrer }, { search: '' }, URLSearchParams)), [false, true, false], 'visitors from the Google app see the prices');
  assert.ok(src.includes(readFileSync(new URL('./vendor/mediabunny-LICENSE.txt', import.meta.url), 'utf8').match(/mediabunny-[\d.]+\.min\.mjs/)[0]), 'the page loads the bundled version');
  // site data blocked or full: the page still works (seen: nothing answered any more, or every export failed)
  const store = window => new Function('window', '"use strict";' + src.match(/const localStorage = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0] + 'return localStorage;')(window);
  const blocked = store({ get localStorage() { throw new Error('denied'); } }); blocked.cm_n = 1; blocked.removeItem('cm_n'); assert.equal(blocked.cm_n, undefined);
  const full = store({ localStorage: Object.freeze({ cm_key: 'K' }) }); full.cm_lag = '0'; assert.deepEqual([full.cm_key, full.cm_lag], ['K', '0'], 'a full storage keeps the Pro key');
}

// ---- The model stops after the first sentence of a clip: the rest is asked for again ----
// seen in two exports of 15 and 16 December 2026: 1 s of speech, a pause, then 19 s of speech without a single caption, because
// both Whisper passes ended at the pause. Words timed after the end of the sound are made up.
{
  const SR = 100, speech = [{ w: 'aussi touché.', s: 0, e: 1 }, { w: 'Marseille a frappé fort dimanche soir.', s: 2, e: 6 }, { w: "Les Marseillais s'imposent dans l'Olympico.", s: 6, e: 10 }];
  const voice = Float32Array.from({ length: 10 * SR }, (_, i) => i >= SR && i < 2 * SR ? 0 : .1 * (-1) ** i); let calls = 0;
  const asrNow = new Function('SR', 'const alive = () => {}, console = { warn() {} };' + fn('joinWords') + fn('spread') + fn('soundAfter') + fn('spoken') + 'async ' + fn('asrNow') + 'return asrNow;')(SR);
  const quits = heard => async (audio, { return_timestamps }) => {   // hears one sentence, then stops
    calls++; const at = 10 - audio.length / SR;
    if (return_timestamps === 'word') return { chunks: [{ text: ' made', timestamp: [29.98, 29.98] }, { text: ' ok', timestamp: [.5, .8] }] };
    const next = heard.find(g => g.s >= at - .01); return { chunks: next ? [{ text: next.w, timestamp: [next.s - at, next.e - at] }] : [] };
  };
  assert.deepEqual((await asrNow(quits(speech), voice, 'seg', 'fr')).map(g => [g.w, +g.s.toFixed(2), +g.e.toFixed(2)]), speech.map(g => [g.w, g.s, g.e]), 'every sentence, at its own time');
  assert.deepEqual((await asrNow(quits(speech), voice, 'word', 'fr')).map(x => x.w), ['ok'], 'no word timed after the end');
  calls = 0; await asrNow(quits(speech), voice.subarray(0, 2 * SR), 'seg', 'fr'); assert.equal(calls, 2 - 1, 'silence after the sentence: nothing more is asked');
  const song = [speech[0], { w: 'Merci.', s: 1, e: 10 }];
  assert.equal((await asrNow(quits(song), voice, 'seg', 'fr')).length, 1, 'one word over 9 s of sound is made up on music: left out');
}

// ---- A stretch the word pass misses twice is heard again sentence by sentence, each at its own time ----
{
  const SR = 100, segs = [{ w: 'un deux trois', s: 0, e: 1 }, { w: 'quatre cinq six', s: 1.5, e: 4 }, { w: 'sept huit neuf', s: 4, e: 8 }];
  const said = segs.flatMap(g => spread([g])), audio = Float32Array.from({ length: 8 * SR }, (_, i) => i / SR), starts = [];
  const asrRaw = async (t, part) => { const from = part[0], to = from + part.length / SR; starts.push(+from.toFixed(1)); return part.length / SR > 6 ? [] : said.filter(x => x.s >= from - .01 && x.e <= to + .01).map(x => ({ ...x, s: x.s - from, e: x.e - from })); };
  const wordsOf = new Function('SR', 'asrRaw', src.match(/const BLOCK = \d+, OVERLAP = \d+;/)[0] + ['joinHeard', 'missing', 'runs', 'patchWords', 'spread'].map(fn).join('') + constant('joinBlocks') + 'async ' + fn('blockwise') + 'async ' + fn('wordsOf') + 'return wordsOf;')(SR, asrRaw);
  const got = await wordsOf(null, audio, 'fr', () => true, segs);
  assert.deepEqual(got.map(x => [x.w, +x.s.toFixed(2)]), said.map(x => [x.w, +x.s.toFixed(2)]), 'the times come from the voice');
  assert.deepEqual(starts, [0, 0, 0, 1.5, 4], 'whole, then together, then one by one');
}

// ---- The user's own clips: trimmed where the player is, kept when the list is made again ----
{
  const m = { start: 100, end: 135 };
  assert.deepEqual(trim(m, 'in', 110, 600), [110, 135]); assert.deepEqual(trim(m, 'out', 120, 600), [100, 120]);
  assert.deepEqual(trim(m, 'in', 300, 600), [300, 335], 'past its end, the clip moves there with its length');
  assert.deepEqual(trim(m, 'in', 590, 600), [565, 600], 'and stays inside the video');
  assert.deepEqual(trim(m, 'out', 20, 600), [0, 35]); assert.deepEqual(trim(m, 'out', 500, 600), [465, 500], 'never over 3 min');
  const own = { start: 10, end: 20, hook: 'mine', mine: true }, kept = keepHooks([own, { start: 100, end: 130, hook: 'A' }], [{ start: 5, end: 25, hook: '' }, { start: 105, end: 125, hook: '' }]);
  assert.deepEqual(kept.map(k => k.hook), ['', 'A', 'mine']); assert.equal(kept[2], own);
}

// ---- Every sentence of the page has its French, with the same values in it ----
{
  const { default: fr } = await import('./fr.js'), page = src.replace(/<(script|style)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ''), wanted = new Set();
  for (const [, t] of page.matchAll(/>([^<]+)</g)) wanted.add(t.trim());
  for (const [, t] of page.matchAll(/\s(?:title|placeholder|aria-label|alt)="([^"]+)"|<meta (?:name="description"|property="og:(?:title|description)") content="([^"]+)"/g)) wanted.add(t);
  for (const [, , t] of page.matchAll(/<meta (name="description"|property="og:(?:title|description)") content="([^"]+)"/g)) wanted.add(t);
  const code = src.slice(src.indexOf('<script type="module">'));
  for (let i = code.search(/\bT`/); i >= 0;) {   // T`…${value}…` -> …{0}…, a value may hold a T`…` of its own
    let k = '', n = 0, j = i + 2;
    while (code[j] !== '`') if (code.startsWith('${', j)) { let d = 1; for (j += 2; d; j++) d += (code[j] === '{') - (code[j] === '}'); k += `{${n++}}`; } else k += code[j++];
    wanted.add(k); const next = code.slice(i + 2).search(/\bT`/); i = next < 0 ? -1 : i + 2 + next;
  }
  for (const step of ['load', 'podcast', 'captions', 'fast', 'render']) for (const lite of [true, false]) wanted.add(recovery(step, { lite, small: lite, touch: true }).text).add(recovery(step, { best: true }).text);
  const same = ['Clip', 'Mill', 'FAQ', 'FR', 'Pro', 'ClipMill Pro', 'En français', 'CLIPMILL-XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX'];
  const values = t => [...new Set(t.match(/\{\d\}/g))].sort().join();
  let count = 0;
  for (const k of wanted) if (/\p{L}{2}|\$\d/u.test(k ?? '') && !same.includes(k)) { count++; assert.ok(fr[k], 'no French in fr.js for: ' + k); }
  for (const k in fr) { assert.ok(wanted.has(k), 'fr.js: no longer in the page: ' + k); if (!k.startsWith('{0} free export')) assert.equal(values(fr[k]), values(k), 'values of: ' + k); }
  assert.ok(count > 200, count + ' sentences found');
  console.log(count + ' sentences in both languages.');
}
console.log('All checks passed.');
