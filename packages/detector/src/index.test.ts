import { describe, expect, it } from 'vitest';
import { DETECTOR_VERSION } from './index';

describe('detector package', () => {
  it('exposes a version', () => {
    expect(DETECTOR_VERSION).toBe('0.0.0');
  });
});
