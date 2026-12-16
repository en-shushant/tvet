import { describe, it, expect } from 'vitest';
import { lineStatus, checklistFigures, DOCS_STEP } from '../src/components/tenders/checklistStatus.js';
import { stepFromSlug } from '../src/components/tenders/addresses.js';

describe('checklist status', () => {
  const reqs = [{ id: 1, mandatory: true }, { id: 2, mandatory: true, met: true }, { id: 3, mandatory: false }];
  it('marks lines', () => {
    expect(lineStatus(reqs[0], [], '2090-01-01')).toBe('missing');
    expect(lineStatus(reqs[1], [], '2090-01-01')).toBe('ready');
    expect(lineStatus(reqs[2], [], '2090-01-01')).toBe(null);
    expect(lineStatus(reqs[0], [{ requirement_id: 1 }], '2090-01-01')).toBe('ready');
  });
  it('summarises', () => {
    const f = checklistFigures(reqs, [], '2090-01-01');
    expect(f.total).toBe(3);
    expect(f.missing).toBe(1);
    expect(f.text).toContain('1 of 3 ready');
  });
  it('has its address', () => {
    expect(DOCS_STEP).toBe(6);
    expect(stepFromSlug('documents')).toBe(6);
  });
});
