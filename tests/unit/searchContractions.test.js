const test = require('node:test');
const assert = require('node:assert/strict');
const { contractionVariants, MAX_VARIANTS } = require('../../api/utils/searchContractions');

const sorted = (v) => [...v].sort();

test('expands and contracts pronoun + is', () => {
  assert.deepEqual(contractionVariants('what is the fact'), [
    'what is the fact',
    "what's the fact",
  ]);
  assert.deepEqual(contractionVariants("what's the fact"), ["what's the fact", 'what is the fact']);
  assert.deepEqual(contractionVariants('What’s up'), ['What’s up', 'What is up']);
});

test('does not treat possessives or apostrophe-less words as contractions', () => {
  assert.deepEqual(contractionVariants("vedal's chair"), ["vedal's chair"]);
  assert.deepEqual(contractionVariants('vedal is here'), ['vedal is here']);
  assert.deepEqual(contractionVariants('well were ill its'), ['well were ill its']);
  assert.deepEqual(contractionVariants("I'd go"), ["I'd go"]);
});

test('needs whole words', () => {
  assert.deepEqual(contractionVariants('whatis thatisnt'), ['whatis thatisnt']);
  assert.deepEqual(contractionVariants('somewhat is'), ['somewhat is']);
});

test('negatives, including irregular ones', () => {
  assert.deepEqual(
    sorted(contractionVariants("don't stop")),
    sorted(["don't stop", 'do not stop'])
  );
  assert.deepEqual(
    sorted(contractionVariants('i can not')),
    sorted(['i can not', 'i cannot', "i can't"])
  );
  assert.deepEqual(sorted(contractionVariants("won't")), sorted(["won't", 'will not']));
});

test('combines overlapping rules without producing nonsense', () => {
  assert.deepEqual(
    sorted(contractionVariants('it is not')),
    sorted(['it is not', "it's not", "it isn't"])
  );
  assert.deepEqual(
    sorted(contractionVariants("i'm sure you're right")),
    sorted([
      "i'm sure you're right",
      "i am sure you're right",
      "i'm sure you are right",
      'i am sure you are right',
    ])
  );
});

test('keeps wildcards and caps the number of variants', () => {
  assert.deepEqual(contractionVariants('what is the * fact'), [
    'what is the * fact',
    "what's the * fact",
  ]);
  const many = contractionVariants('it is he is she is who is');
  assert.equal(many.length, MAX_VARIANTS);
  assert.equal(many[0], 'it is he is she is who is');
});

test('expands apostrophe-less contractions that are not ordinary words', () => {
  assert.deepEqual(contractionVariants('dont stop'), ['dont stop', 'do not stop']);
  assert.deepEqual(contractionVariants('im sure youre right').length, 4);
  assert.deepEqual(contractionVariants('whats up'), ['whats up', 'what is up']);
  assert.deepEqual(contractionVariants('shant'), ['shant', 'shall not']);
  assert.deepEqual(contractionVariants('cant wont'), ['cant wont']);
  assert.deepEqual(contractionVariants('hell shell'), ['hell shell']);
});

test("treats `dont` and `don't` as the same variant", () => {
  // `do not` contracts back to `don't`, which normalizes like `dont`: not listed twice.
  assert.deepEqual(contractionVariants('dont'), ['dont', 'do not']);
  assert.deepEqual(contractionVariants('do not'), ['do not', "don't"]);
});
