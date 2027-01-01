import { describe, it, expect } from 'vitest';
import { fillFromClient } from '../src/components/tenders/common.js';

const a = { id: 1, address: 'Pokhara', phone: '061', signatoryPosition: 'Chief' };
const b = { id: 2, address: 'Butwal', phone: '', signatoryPosition: 'Director' };

describe('filling a notice from its client', () => {
  it('fills the blanks', () => {
    expect(fillFromClient({}, a)).toMatchObject({ client_id: 1, client_address: 'Pokhara', office_address: 'Pokhara', client_phone: '061', letter_to_title: 'Chief' });
  });
  it('keeps what was typed from the notice', () => {
    expect(fillFromClient({ client_address: 'Ward 4' }, a).client_address).toBe('Ward 4');
  });
  it('replaces the previous client\u2019s details when the client changes', () => {
    const first = fillFromClient({}, a);
    expect(fillFromClient(first, b, a)).toMatchObject({ client_id: 2, client_address: 'Butwal', client_phone: '', letter_to_title: 'Director' });
  });
});
