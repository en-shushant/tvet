/**
 * Entering a person: SLC and +2 qualify nobody to train, the SLC course is filled in, there is no grandfather's
 * name, and the citizenship district is one of 79 listed places.
 */
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { assertNoConsoleErrors } from './setup.js';
import { installFetchStub } from './fixtures.js';
import PersonEditor from '../src/components/pool/PersonEditor.jsx';
import { CITIZENSHIP_DISTRICTS, canonicalDistrict, emptyGeneral, isBasicEducation, normaliseQual, SLC_TITLE }
  from '../src/components/pool/common.js';

describe('the 79 citizenship districts', () => {
  it('are 77 districts plus Nawalparasi and Rukum as older certificates name them', () => {
    expect(CITIZENSHIP_DISTRICTS).toHaveLength(79);
    expect(new Set(CITIZENSHIP_DISTRICTS).size).toBe(79);
    for (const d of ['Nawalparasi', 'Rukum', 'Nawalparasi (East)', 'Nawalparasi (West)', 'East Rukum', 'West Rukum', 'Kathmandu']) {
      expect(CITIZENSHIP_DISTRICTS, d).toContain(d);
    }
  });
  it('map the spellings already in the records to the listed name', () => {
    expect(canonicalDistrict('Makawanpur')).toBe('Makwanpur');
    expect(canonicalDistrict('Kavre')).toBe('Kavrepalanchok');
    expect(canonicalDistrict('kathmandu')).toBe('Kathmandu');
    expect(canonicalDistrict('Nawalparasi`')).toBe('Nawalparasi');
    expect(canonicalDistrict('Nowhere')).toBe('Nowhere');
    expect(canonicalDistrict('')).toBe('');
  });
});

describe('SLC and +2', () => {
  it('start with the School Leaving Certificate as the course', () => {
    expect(emptyGeneral('SLC/SEE').title).toBe(SLC_TITLE);
    expect(emptyGeneral('+2/HSEB').title).toBe('');
    expect(emptyGeneral('Diploma').title).toBe('');
  });
  it('are recognised, and TSLC, JTA and the rest are not', () => {
    expect(isBasicEducation(emptyGeneral('SLC/SEE'))).toBe(true);
    expect(isBasicEducation(emptyGeneral('+2/HSEB'))).toBe(true);
    for (const l of ['TSLC', 'JTA', 'Diploma', 'Bachelor']) expect(isBasicEducation(emptyGeneral(l)), l).toBe(false);
  });
  it('never carry a rule that qualifies them to train', () => {
    expect(normaliseQual({ ...emptyGeneral('SLC/SEE'), rule_id: 12 }).rule_id).toBeNull();
    expect(normaliseQual({ ...emptyGeneral('+2/HSEB'), rule_id: 12 }).rule_id).toBeNull();
    expect(normaliseQual({ ...emptyGeneral('Diploma'), title: 'Diploma in Civil', institution: 'X', rule_id: 12 }).rule_id).toBe(12);
  });
});

describe('the person form', () => {
  let container, root;
  const mount = async (props = {}) => {
    installFetchStub();
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<PersonEditor person={null} rules={[]} occupations={[]} onSave={() => {}} onCancel={() => {}} {...props} />); });
  };
  const click = async (el) => { await act(async () => { el.click(); }); };
  const chip = (t) => [...container.querySelectorAll('button, [data-md]')].find(b => b.textContent.trim().endsWith(t));
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
  beforeEach(() => {});
  assertNoConsoleErrors();

  it('has no grandfather’s name', async () => {
    await mount();
    expect(container.textContent).not.toMatch(/grandfather/i);
  });

  it('chooses the citizenship district from 79 places', async () => {
    await mount();
    const field = [...container.querySelectorAll('label')].find(l => l.textContent.includes('Issued in district'));
    const select = field.querySelector('select');
    expect(select).toBeTruthy();
    const options = [...select.options].map(o => o.value).filter(Boolean);
    expect(options).toHaveLength(79);
  });

  it('opens an old record with a misspelt district already corrected', async () => {
    await mount({ person: { id: 5, full_name: 'Old Record', person_type: 'Trainer', citizenship_district: 'Makawanpur', qualifications: [], experience: [] } });
    const field = [...container.querySelectorAll('label')].find(l => l.textContent.includes('Issued in district'));
    expect(field.querySelector('select').value).toBe('Makwanpur');
  });

  it('fills in the SLC course, and says SLC trains nobody', async () => {
    await mount();
    await click(chip('+ SLC / SEE'));
    const course = [...container.querySelectorAll('input')].find(i => i.value === 'School Leaving Certificate');
    expect(course).toBeTruthy();
    expect(container.textContent).toContain('SLC and +2 do not qualify anyone to train');
  });

  it('refuses a trainer whose only qualification is SLC or +2, and accepts them as support staff', async () => {
    const saved = [];
    await mount({ onSave: (f) => saved.push(f) });
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const name = [...container.querySelectorAll('label')].find(l => l.textContent.includes('Full name')).querySelector('input');
      set.call(name, 'Test Person'); name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(chip('+ SLC / SEE'));
    const inst = [...container.querySelectorAll('label')].find(l => l.textContent.includes('College / institute')).querySelector('input');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(inst, 'Some School'); inst.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(chip('Save to the pool'));
    expect(container.textContent).toContain('SLC and +2 alone cannot qualify someone to train');
    expect(saved).toHaveLength(0);
    await click(chip('Support Staff'));
    await click(chip('Save to the pool'));
    expect(saved).toHaveLength(1);
  });

  it('has no separate "Trainer type" block above Personal, and no toggle that hides general or vocational education', async () => {
    await mount();
    expect(container.textContent).not.toContain('Trainer type');
    expect(container.querySelector('[aria-label="Which kind of education"]')).toBeNull();
    expect(container.textContent).toContain('General — school and university');
    expect(container.textContent).toContain('Vocational — NSTB skill tests');
    // the NSTB symbol-number lookup is one fold away, not in the way
    const fold = [...container.querySelectorAll('details')].find(d => /symbol/i.test(d.textContent));
    expect(fold).toBeTruthy();
    expect(fold.hasAttribute('open')).toBe(false);
  });

  it('keeps remarks and availability behind "More", open when they matter', async () => {
    await mount();
    const more = [...container.querySelectorAll('details')].find(d => d.textContent.includes('Remarks'));
    expect(more).toBeTruthy();
    expect(more.hasAttribute('open')).toBe(false);
    await act(async () => { root.unmount(); }); container.remove();
    await mount({ person: { id: 9, full_name: 'X', person_type: 'Trainer', remarks: 'Only weekends', qualifications: [], experience: [] } });
    const open = [...container.querySelectorAll('details')].find(d => d.textContent.includes('Remarks'));
    expect(open.hasAttribute('open')).toBe(true);
  });

  it('shows a TOT as one line: who gave it is a button, the title and rule sit behind a fold', async () => {
    await mount();
    await click(chip('+ TOT · TITI'));
    const group = container.querySelector('[aria-label="Given by"]');
    expect([...group.querySelectorAll('button')].map(b => b.textContent.trim())).toEqual(['TITI', 'NAVT', 'Other']);
    expect(group.querySelector('[aria-pressed="true"]').textContent.trim()).toBe('TITI');
    await click([...group.querySelectorAll('button')].find(b => b.textContent.trim() === 'NAVT'));
    expect(group.querySelector('[aria-pressed="true"]').textContent.trim()).toBe('NAVT');
    expect(container.textContent).toContain('National Academy of Vocational Training');
    const fold = [...container.querySelectorAll('details')].find(d => d.textContent.includes('Title and what it qualifies'));
    expect(fold.hasAttribute('open')).toBe(false);
  });
});

