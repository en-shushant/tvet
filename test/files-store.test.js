import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { pagesOf, describePage } = require('../backend/lib/filesSync');
const ft = require('../backend/lib/fileTypes');

describe('files store helpers', () => {
  it('reads a certificate column as one page or a list of pages', () => {
    expect(pagesOf('')).toEqual([]);
    expect(pagesOf('https://x/a.pdf')).toEqual(['https://x/a.pdf']);
    expect(pagesOf('["https://x/1.jpg","https://x/2.jpg"]')).toHaveLength(2);
  });
  it('names a page by its type and page number', () => {
    expect(describePage('https://x/1.jpg', 'VAT', 2, 3)).toMatchObject({ storage: 'r2', mime: 'image/jpeg', name: 'VAT (page 2).jpg' });
    expect(describePage('data:application/pdf;base64,QUJD', 'OCR', 1, 1)).toMatchObject({ storage: 'data', name: 'OCR.pdf', size: 3 });
  });
  it('maps every certificate column to exactly one type', () => {
    expect(ft.COLUMNS).toHaveLength(9);
    expect(new Set(ft.TYPES.map(t => t.id)).size).toBe(ft.TYPES.length);
  });
  it('names tender file types', () => {
    expect(ft.tenderType('Bidding document')).toBe('tender_bidding_document');
  });
});
