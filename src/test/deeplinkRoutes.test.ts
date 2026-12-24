import { describe, it, expect } from 'vitest';
import { getCurrentRoute, buildHash } from '../utils/deeplink';

describe('Deep-link route coverage', () => {
  it('resolves #/performance-review alias to performance-review', () => {
    window.location.hash = '#/performance-review';
    expect(getCurrentRoute()).toEqual({ path: 'performance-review', params: null });
  });

  it('resolves and builds #/super-admin', () => {
    expect(buildHash('super-admin')).toBe('#/super-admin');
    window.location.hash = '#/super-admin';
    expect(getCurrentRoute()).toEqual({ path: 'super-admin', params: null });
  });
});
