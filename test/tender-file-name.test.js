import { describe, it, expect } from 'vitest';
import { nameFor } from '../src/components/tenders/TenderFiles.jsx';

describe('the name given to an uploaded tender file', () => {
  it('keeps the file name when none is typed', () => expect(nameFor('  ', 'scan001.pdf')).toBe('scan001.pdf'));
  it('keeps the original extension', () => expect(nameFor('Addendum 2', 'scan001.pdf')).toBe('Addendum 2.pdf'));
  it('does not double an extension', () => expect(nameFor('Addendum 2.PDF', 'scan001.pdf')).toBe('Addendum 2.PDF'));
  it('turns slashes into dashes', () => expect(nameFor('A/B', 'x.docx')).toBe('A-B.docx'));
});
