import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// ocr.js loads onnxruntime on import, so only its pure functions are extracted here
const src = fs.readFileSync(new URL('../extension/lib/ocr.js', import.meta.url), 'utf8');
const pick = (name) => src.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n}\\n`))[0].replace('export ', '');
const consts = src.match(/const HANGUL[\s\S]*?const count = .*\n/)[0];
const { cleanLine, isSpeech, groupRuns, joinLines, dropOutlines, addSmallKana } = new Function(`${consts}${['cleanLine', 'isSpeech', 'groupRuns', 'joinLines', 'dropOutlines', 'addSmallKana'].map(pick).join('\n')}return{cleanLine,isSpeech,groupRuns,joinLines,dropOutlines,addSmallKana}`)();

test('fixes Japanese OCR errors', () => {
  assert.equal(cleanLine('いいょ', 'ja'), 'いいよ');
  assert.equal(cleanLine('すいちゃん', 'ja'), 'すいちゃん');
  assert.equal(cleanLine('え口', 'ja'), 'えっ');
  assert.equal(cleanLine('問い詰められたり：', 'ja'), '問い詰められたり…');
  assert.equal(cleanLine('//今日の', 'ja'), '今日の');
  assert.equal(cleanLine('「はい」', 'ja'), '「はい」');
});
test('small kana and missing punctuation', () => {
  assert.equal(cleanLine('仕事ラッシユも', 'ja'), '仕事ラッシュも');
  assert.equal(joinLines(['不味いですよね', '僕なんかが'], 'ja'), '不味いですよね。僕なんかが');
  assert.equal(joinLines(['アイドルです', 'から'], 'ja'), 'アイドルですから');
});
test('drops decorations', () => {
  assert.equal(isSpeech('00', 0.9, 'ja'), false);
  assert.equal(isSpeech('我', 0.3, 'ja'), false);
  assert.equal(isSpeech('えっ', 0.9, 'ja'), true);
  assert.equal(isSpeech('NO', 0.9, 'en'), true);
});
test('splits columns, drops outlines', () => assert.deepEqual(groupRuns([[0, 3], [20, 46], [60, 70], [74, 86], [100, 126], [140, 150]], 150), [[20, 46], [60, 86], [100, 126]]));
test('a bubble outline is erased, lettering is kept', () => {
  const rows = ['#.........', '#..##.....', '#..##...##', '#.........', '#..##.....', '.#........'];
  const ink = Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0));
  const left = dropOutlines(ink, 10, 6);
  assert.deepEqual(rows.map((_, y) => [...left.slice(y * 10, y * 10 + 10)].map((v) => (v ? '#' : '.')).join('')), ['..........', '...##.....', '...##...##', '..........', '...##.....', '..........']);
});
test('puts back small kana and long vowel marks, nothing else', () => {
  assert.equal(addSmallKana('オルアプです!', 'オールアップでーす！'), 'オールアップでーす!');
  assert.equal(addSmallKana('フンの皆さん', 'フアンの皆さん'), 'ファンの皆さん');
  assert.equal(addSmallKana('私服チキ風グズ', '私服チェキ風グツズ'), '私服チェキ風グッズ');
  assert.equal(addSmallKana('どれも良かたです!', 'どれも良かつたです!'), 'どれも良かったです!');
  assert.equal(addSmallKana('前回好評でしたからね', '前回好評でしたかりね'), '前回好評でしたからね');
  assert.equal(addSmallKana('担当になった', '担当になつた'), '担当になった');
  assert.equal(addSmallKana('すいせいさん', '慧只鏡'), 'すいせいさん');
});
