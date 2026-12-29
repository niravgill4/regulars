import { describe, expect, it } from 'vitest';
import { extractNumbers, type NumberToken } from '../src/narrative/numbers.ts';

const tok = (kind: NumberToken['kind'], sign: NumberToken['sign'], value: number, text: string): NumberToken => ({
  kind,
  sign,
  value,
  text,
});

describe('extractNumbers worked examples', () => {
  it('reads signed money, signed plain numbers, and the sign of each', () => {
    expect(extractNumbers('Weekly revenue: −$180 to +$60 (most likely −$40). Regular visits: −3 to +1.')).toEqual([
      tok('money', '-', 180, '−$180'),
      tok('money', '+', 60, '+$60'),
      tok('money', '-', 40, '−$40'),
      tok('number', '-', 3, '−3'),
      tok('number', '+', 1, '+1'),
    ]);
  });

  it('reads "85 percent" as one percent token', () => {
    expect(extractNumbers('about 85 percent of regulars')).toEqual([tok('percent', '', 85, '85 percent')]);
  });

  it('reads a decimal money amount with a thousands separator as one token', () => {
    expect(extractNumbers('$1,240.50')).toEqual([tok('money', '', 1240.5, '$1,240.50')]);
  });

  it('reads a currency code before the amount', () => {
    expect(extractNumbers('CHF 1,200')).toEqual([tok('money', '', 1200, 'CHF 1,200')]);
  });

  it('reads "dozen" as a word quantity', () => {
    expect(extractNumbers('you might lose a dozen orders')).toEqual([tok('word', '', 12, 'dozen')]);
  });

  it('reads a time range as two time tokens with no sign', () => {
    expect(extractNumbers('11:30–14:00')).toEqual([tok('time', '', 690, '11:30'), tok('time', '', 840, '14:00')]);
  });
});

describe('extractNumbers sign rules', () => {
  it('does not treat a hyphen or en dash after a digit as a sign', () => {
    expect(extractNumbers('3-5')).toEqual([tok('number', '', 3, '3'), tok('number', '', 5, '5')]);
    expect(extractNumbers('$180–$240')).toEqual([tok('money', '', 180, '$180'), tok('money', '', 240, '$240')]);
  });

  it('does not treat a hyphen after a letter as a sign', () => {
    expect(extractNumbers('12-week')).toEqual([tok('number', '', 12, '12')]);
  });

  it('reads a sign between the currency symbol and the digits', () => {
    expect(extractNumbers('$-5')).toEqual([tok('money', '-', 5, '$-5')]);
  });

  it('reads a plus or minus before a percent', () => {
    expect(extractNumbers('+5% and −2 percent')).toEqual([
      tok('percent', '+', 5, '+5%'),
      tok('percent', '-', 2, '−2 percent'),
    ]);
  });

  it('reads a hyphen with a space before it as a sign', () => {
    expect(extractNumbers('from -5 up')).toEqual([tok('number', '-', 5, '-5')]);
  });

  it('reads a hyphen-minus or U+2212 minus after a letter-free boundary as a sign', () => {
    expect(extractNumbers('(-$5)')).toEqual([tok('money', '-', 5, '-$5')]);
  });
});

describe('extractNumbers money', () => {
  it('reads a currency symbol after the amount', () => {
    expect(extractNumbers('180 €')).toEqual([tok('money', '', 180, '180 €')]);
  });

  it('does not treat a code glued to the digits as money', () => {
    expect(extractNumbers('CHF180')).toEqual([tok('number', '', 180, '180')]);
  });

  it('reads a sign before a currency code', () => {
    expect(extractNumbers('−CHF 180')).toEqual([tok('money', '-', 180, '−CHF 180')]);
  });
});

describe('extractNumbers percent and time', () => {
  it('reads a decimal percent', () => {
    expect(extractNumbers('12.5%')).toEqual([tok('percent', '', 12.5, '12.5%')]);
  });

  it('reads "per cent"', () => {
    expect(extractNumbers('40 per cent')).toEqual([tok('percent', '', 40, '40 per cent')]);
  });

  it('reads a time as hours times 60 plus minutes', () => {
    expect(extractNumbers('open 09:05')).toEqual([tok('time', '', 545, '09:05')]);
  });
});

describe('extractNumbers plain numbers', () => {
  it('reads thousands separators and decimals', () => {
    expect(extractNumbers('1,240 visits, 12.5 average')).toEqual([
      tok('number', '', 1240, '1,240'),
      tok('number', '', 12.5, '12.5'),
    ]);
  });

  it('keeps digits attached to letters', () => {
    expect(extractNumbers('4th P90 3x')).toEqual([
      tok('number', '', 4, '4'),
      tok('number', '', 90, '90'),
      tok('number', '', 3, '3'),
    ]);
  });
});

describe('extractNumbers spelled-out words', () => {
  it.each([
    ['zero', 0],
    ['two', 2],
    ['twenty', 20],
    ['Thirty', 30],
    ['NINETY', 90],
    ['hundred', 100],
    ['thousand', 1000],
    ['million', 1000000],
    ['dozen', 12],
    ['half', 0.5],
    ['twice', 2],
    ['double', 2],
    ['doubled', 2],
    ['doubles', 2],
    ['couple', 2],
    ['triple', 3],
    ['tripled', 3],
  ])('reads %s as %s', (word, value) => {
    expect(extractNumbers(word)).toEqual([tok('word', '', value, word)]);
  });

  it('reads "one" only before the listed nouns', () => {
    expect(extractNumbers('one stop')).toEqual([tok('word', '', 1, 'one')]);
    expect(extractNumbers('One regular')).toEqual([tok('word', '', 1, 'One')]);
    expect(extractNumbers('one percent')).toEqual([tok('word', '', 1, 'one')]);
    expect(extractNumbers('one of them')).toEqual([]);
    expect(extractNumbers('no one')).toEqual([]);
  });

  it('does not match words that only contain a quantity word', () => {
    expect(extractNumbers('someone often tone none')).toEqual([]);
  });

  it('returns at least one token for a compound word', () => {
    const tokens = extractNumbers('twenty-five');
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens[0]).toEqual(tok('word', '', 20, 'twenty'));
  });
});
