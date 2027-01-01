import test from 'node:test';
import assert from 'node:assert/strict';
import { applyNames, normalizeEnglish, parsePairs } from '../extension/lib/text.js';

test('name table', () => assert.deepEqual({ ...parsePairs('\uFEFF萧炎=Tiêu Viêm\n# comment\n\n=x\nA=') }, { 萧炎: 'Tiêu Viêm' }));
test('longer names are replaced first', () => assert.equal(applyNames('田中太郎と田中', { 田中: 'Tanaka', 田中太郎: 'Tanaka Taro' }, 'ja'), 'Tanaka Taro と Tanaka'));
test('Latin names match whole words only', () => assert.equal(applyNames('Al called Alice', { Al: 'An$&' }, 'en'), 'An$& called Alice'));
test('all caps', () => assert.equal(normalizeEnglish("THANK yOU. I'M FINE!"), "Thank you. I'm fine!"));
test('keeps normal sentences', () => assert.equal(normalizeEnglish('Hello NASA'), 'Hello NASA'));
test('splits a glued I', () => { assert.equal(normalizeEnglish('IWILL GO. IAM OK'), 'I will go. I am ok'); assert.equal(normalizeEnglish('It was'), 'It was'); });
