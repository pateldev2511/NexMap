import { expect, it } from 'vitest';
import { amountOrNone, positiveOrNone } from './numberField';

it('a typed amount is never negative, and blank clears it', () => {
  expect(['', ' ', 'abc', '-9000', '0', '12.5'].map(amountOrNone)).toEqual([undefined, undefined, undefined, 0, 0, 12.5]);
  expect(['', '-5', '0', '500'].map(positiveOrNone)).toEqual([undefined, undefined, undefined, 500]);
});
