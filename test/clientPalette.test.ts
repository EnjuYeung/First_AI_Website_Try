import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useClientPreferences } from '../hooks/useClientPreferences';

afterEach(() => localStorage.clear());

it('starts new browsers in signal orange and remembers an explicit teal choice', () => {
  const first = renderHook(useClientPreferences);
  expect(first.result.current.colorTheme).toBe('orange');
  act(() => first.result.current.setColorTheme('default'));
  first.unmount();
  expect(renderHook(useClientPreferences).result.current.colorTheme).toBe('default');
});

it.each(['blue', 'violet', 'rose', 'orange'])('restores the %s palette', (palette) => {
  localStorage.setItem('subm.colorTheme', palette);
  expect(renderHook(useClientPreferences).result.current.colorTheme).toBe(palette);
});
