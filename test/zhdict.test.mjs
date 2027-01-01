import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ZhDict } from '../extension/lib/zhdict.js';
import { cleanGloss } from '../scripts/build-dict.mjs';

const base = JSON.parse(fs.readFileSync(new URL('../extension/assets/zh.json', import.meta.url)));
const d = new ZhDict(base, { names: { 蕭炎: 'Tiêu Viêm' }, phrases: { 斗气: 'đấu khí/khí' } });

const cases = {
  '你是谁？': 'Ngươi là ai?',
  '我的师父': 'Sư phụ của ta',
  '師父，救命！': 'Sư phụ, cứu mạng!',
  '这个人': 'Người này',
  '太可怕了！': 'Đáng sợ quá!',
  '萧炎的斗气': 'Đấu khí của Tiêu Viêm',
  '林凡，你终于回来了！': 'Lâm Phàm, ngươi cuối cùng trở về rồi!',
  '你到底想要什么？': 'Ngươi rốt cuộc muốn cái gì?',
  '我知道了。': 'Ta biết rồi.',
};
for (const [zh, vi] of Object.entries(cases)) test(zh, () => assert.equal(d.translate(zh), vi));

test('cleanGloss drops notes', () => {
  assert.equal(cleanGloss(['(tiếng lóng) cảm ơn (từ vay mượn)']), 'cảm ơn');
  assert.equal(cleanGloss(['(trợ từ)', 'gì?']), 'gì');
  assert.equal(cleanGloss(['biến thể của 瞭|了[liao3]']), '');
});
test('a key that matches an Object property is safe', () => assert.equal(d.translate('constructor'), 'Constructor'));
