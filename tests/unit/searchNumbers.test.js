const test = require('node:test');
const assert = require('node:assert/strict');
const { expandVariants } = require('../../api/utils/searchVariants');
const { numberRewrites } = require('../../api/utils/searchNumbers');
const { contractionRewrites } = require('../../api/utils/searchContractions');

const numberVariants = (v) => expandVariants(v, [numberRewrites]);

test('digits and words find each other', () => {
  assert.deepEqual(numberVariants('top 10'), ['top 10', 'top ten']);
  assert.deepEqual(numberVariants('top ten'), ['top ten', 'top 10']);
  assert.deepEqual(numberVariants('Top Ten'), ['Top Ten', 'Top 10']);
  assert.deepEqual(numberVariants('21 pilots'), ['21 pilots', 'twenty one pilots']);
  assert.deepEqual(numberVariants('twenty-one pilots'), ['twenty-one pilots', '21 pilots']);
  assert.deepEqual(numberVariants('twenty one pilots'), ['twenty one pilots', '21 pilots']);
});

test('ordinals', () => {
  assert.deepEqual(numberVariants('10th place'), ['10th place', 'tenth place']);
  assert.deepEqual(numberVariants('tenth place'), ['tenth place', '10th place']);
  assert.deepEqual(numberVariants('the 23rd'), ['the 23rd', 'the twenty third']);
  assert.deepEqual(numberVariants('first place'), ['first place', '1st place']);
});

test('round hundreds and a thousand', () => {
  assert.deepEqual(numberVariants('100'), ['100', 'one hundred', 'a hundred']);
  assert.deepEqual(numberVariants('a hundred times'), ['a hundred times', '100 times', 'one hundred times']);
  assert.deepEqual(numberVariants('three hundred'), ['three hundred', '300']);
  assert.deepEqual(numberVariants('1000 subs'), ['1000 subs', 'one thousand subs', 'a thousand subs']);
  assert.deepEqual(numberVariants('100th'), ['100th', 'one hundredth']);
});

test('a lone small number is not expanded, but one in a phrase is', () => {
  assert.deepEqual(numberVariants('one'), ['one']);
  assert.deepEqual(numberVariants('1'), ['1']);
  assert.deepEqual(numberVariants('first'), ['first']);
  assert.deepEqual(numberVariants('ten'), ['ten', '10']);
  assert.deepEqual(numberVariants('top 1'), ['top 1', 'top one']);
});

test('leaves uncovered or ambiguous numbers alone', () => {
  assert.deepEqual(numberVariants('in 2024'), ['in 2024']);
  assert.deepEqual(numberVariants('150 subs'), ['150 subs']);
  assert.deepEqual(numberVariants('1.5 hours'), ['1.5 hours']);
  assert.deepEqual(numberVariants('1,000 subs'), ['1,000 subs']);
  assert.deepEqual(numberVariants('at 10:30'), ['at 10:30']);
  assert.deepEqual(numberVariants('wait a second'), ['wait a second']);
  assert.deepEqual(numberVariants('2nd place'), ['2nd place', 'second place']);
});

test('needs whole words and keeps wildcards', () => {
  assert.deepEqual(numberVariants('someone often'), ['someone often']);
  assert.deepEqual(numberVariants('abc10 v2'), ['abc10 v2']);
  assert.deepEqual(numberVariants('top *0'), ['top *0']);
  assert.deepEqual(numberVariants('top 10 * list'), ['top 10 * list', 'top ten * list']);
});

test('combines with contractions and other numbers', () => {
  assert.deepEqual(numberVariants('top 10 in 2 days'), [
    'top 10 in 2 days',
    'top ten in 2 days',
    'top 10 in two days',
    'top ten in two days',
  ]);
  assert.deepEqual(expandVariants("don't do top 10", [contractionRewrites, numberRewrites]), [
    "don't do top 10",
    'do not do top 10',
    "don't do top ten",
    'do not do top ten',
  ]);
});
