import assert from 'node:assert/strict';
import test from 'node:test';
import { compareOutputs, firstDifference, normalizeOutput } from '../src/runner.js';

test('strict 比对：行尾空格与末尾空行不算错，行内空格算错', () => {
  assert.equal(compareOutputs('4  \n', '4\n', 'strict').equal, true);
  assert.equal(compareOutputs('4\n\n\n', '4\n', 'strict').equal, true);
  assert.equal(compareOutputs('4 5\n', '45\n', 'strict').equal, false);
});

test('ignoreCase：大小写不敏感', () => {
  assert.equal(compareOutputs('YES\n', 'yes\n', 'ignoreCase').equal, true);
  assert.equal(compareOutputs('YES\n', 'yes\n', 'strict').equal, false);
});

test('ignoreSpaces：忽略所有空白与换行', () => {
  assert.equal(compareOutputs('1 2\n3\n', '123', 'ignoreSpaces').equal, true);
  assert.equal(compareOutputs('1 2 4\n', '1 2 3\n', 'ignoreSpaces').equal, false);
});

test('float：数值容差 1e-6，非数字仍严格', () => {
  assert.equal(compareOutputs('3.1415926\n', '3.1415927\n', 'float').equal, true);
  assert.equal(compareOutputs('3.1415926\n', '3.1415927\n', 'strict').equal, false);
  assert.equal(compareOutputs('0.3333333\n', '0.3333334\n', 'float').equal, true);
  assert.equal(compareOutputs('0.333\n', '0.334\n', 'float').equal, false);
  assert.equal(compareOutputs('2\n', '2.00001\n', 'float').equal, false);
  assert.equal(compareOutputs('AC\n', 'ac\n', 'float').equal, false);
});

test('firstDifference：定位第一处不同的行和字符', () => {
  const diff = firstDifference('4\n5\n6', '4\n7\n6');
  assert.equal(diff.line, 2);
  assert.equal(diff.expectedLine, '7');
  assert.equal(diff.actualLine, '5');
});

test('firstDifference：输出缺行 / 多行', () => {
  const missing = firstDifference('4', '4\n5');
  assert.equal(missing.line, 2);
  assert.equal(missing.missingLine, true);

  const extra = firstDifference('4\n5', '4');
  assert.equal(extra.line, 2);
  assert.equal(extra.extraLine, true);
});

test('normalizeOutput 保持原行为', () => {
  assert.equal(normalizeOutput('a  \r\nb\n\n'), 'a\nb');
});