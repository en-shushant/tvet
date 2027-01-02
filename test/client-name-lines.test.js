import { describe, it, expect } from 'vitest';
import { clientNameLines, limitClientName } from '../src/utils/clientName.js';
import { addressee } from '../src/utils/eoiLetters.js';
import { clientLinesOf } from '../src/reports/coverPage.js';

const name = 'Government of Nepal\nMinistry of Youth and Sports\n National Youth Council \n';

describe('a client name on up to four lines', () => {
  it('trims, drops blanks and stops at four', () => {
    expect(clientNameLines('A\n\n B \nC\nD\nE')).toEqual(['A', 'B', 'C', 'D']);
    expect(limitClientName('A\nB\nC\nD\nE')).toBe('A\nB\nC\nD');
  });
  it('prints each line in the letter recipient', () => {
    expect(addressee({ client_name_lines: name, office_address: 'Kathmandu', client_full_name: 'NYC' }))
      .toEqual(['The Project Director', 'Government of Nepal', 'Ministry of Youth and Sports', 'National Youth Council', 'Kathmandu']);
    expect(addressee({}, ['Chief', 'One\nTwo', ''])).toEqual(['Chief', 'One', 'Two']);
  });
  it('prints each line on the cover without repeating Government of Nepal', () => {
    expect(clientLinesOf({ gon: true, nameLines: clientNameLines(name), address: 'Bhaktapur' }))
      .toEqual(['Government of Nepal', 'Ministry of Youth and Sports', 'National Youth Council', 'Bhaktapur']);
  });
});

describe('lines above and below the client’s name', () => {
  it('prints them in order and leaves out the empty ones', () => {
    expect(addressee({ letter_to_title: 'Chief', letter_top_1: 'Office of the Board', letter_top_2: ' ', client_full_name: 'NSTB', letter_bottom_2: 'Testing Section', office_address: 'Bhaktapur' }))
      .toEqual(['Chief', 'Office of the Board', 'NSTB', 'Testing Section', 'Bhaktapur']);
  });
});

describe('extra lines on the cover', () => {
  it('puts them around the client’s name', () => {
    expect(clientLinesOf({ fullName: 'NSTB', topLines: ['Government of Nepal'], bottomLines: ['Testing Section'], gon: true, address: 'Bhaktapur' }))
      .toEqual(['Government of Nepal', 'NSTB', 'Testing Section', 'Bhaktapur']);
  });
});
