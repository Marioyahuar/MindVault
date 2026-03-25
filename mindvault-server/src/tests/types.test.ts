// Tests unitarios para src/types.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MEMORY_TYPES } from '../types.js';
import type { MemoryType } from '../types.js';

describe('MEMORY_TYPES', () => {
  it('contiene exactamente los 5 tipos esperados', () => {
    const expected = ['fact', 'decision', 'event', 'insight', 'reference'];
    assert.equal(MEMORY_TYPES.length, 5);
    for (const type of expected) {
      assert.ok(
        (MEMORY_TYPES as readonly string[]).includes(type),
        `Falta el tipo "${type}" en MEMORY_TYPES`
      );
    }
  });

  it('acepta "fact" como MemoryType válido', () => {
    const type: MemoryType = 'fact';
    assert.ok((MEMORY_TYPES as readonly string[]).includes(type));
  });

  it('acepta "decision" como MemoryType válido', () => {
    const type: MemoryType = 'decision';
    assert.ok((MEMORY_TYPES as readonly string[]).includes(type));
  });

  it('acepta "event" como MemoryType válido', () => {
    const type: MemoryType = 'event';
    assert.ok((MEMORY_TYPES as readonly string[]).includes(type));
  });

  it('acepta "insight" como MemoryType válido', () => {
    const type: MemoryType = 'insight';
    assert.ok((MEMORY_TYPES as readonly string[]).includes(type));
  });

  it('acepta "reference" como MemoryType válido', () => {
    const type: MemoryType = 'reference';
    assert.ok((MEMORY_TYPES as readonly string[]).includes(type));
  });

  it('no incluye tipos inválidos como "nota"', () => {
    assert.ok(!(MEMORY_TYPES as readonly string[]).includes('nota'));
  });

  it('no incluye tipos inválidos como "memo"', () => {
    assert.ok(!(MEMORY_TYPES as readonly string[]).includes('memo'));
  });
});
