import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Library } from './Library';

it('finds a component by the short name it shows and by its full one', () => {
  const { container } = render(<Library />);
  const found = (q: string) => {
    fireEvent.change(screen.getByLabelText('Search components'), { target: { value: q } });
    return [...container.querySelectorAll('[data-library-item]')].map((e) => e.textContent);
  };
  expect(found('AP')).toContain('AP');
  expect(found('access point')).toEqual(['AP']);
  expect(found('load bal')).toEqual(['LB']);
});

it('finds a component by what people call it', () => {
  const { container } = render(<Library />);
  const found = (q: string) => {
    fireEvent.change(screen.getByLabelText('Search components'), { target: { value: q } });
    return [...container.querySelectorAll('[data-library-item]')].map((e) => e.getAttribute('data-library-item'));
  };
  expect(found('tablet')).toEqual(['mobile']);
  expect(found('iPhone')).toEqual(['mobile']);
  expect(found('wifi')).toContain('access-point');
  expect(found('cctv')).toEqual(['camera']);
});
