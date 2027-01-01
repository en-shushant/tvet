import { describe, it, expect } from 'vitest';
import { tasksFor } from '../src/components/dashboard/TaskStart.jsx';
import { quickPerson } from '../src/components/pool/QuickAdd.jsx';

describe('starting from a task', () => {
  it('offers only what the person may do', () => {
    expect(tasksFor({ role: 'superadmin' }).map(t => t.path)).toEqual(['tenders/new', 'tenders', 'hr/quick', 'hr']);
    expect(tasksFor({ role: 'viewer', canAccessHr: true }).map(t => t.path)).toEqual(['tenders', 'hr']);
    expect(tasksFor({ role: 'editor' })).toEqual([]);
  });
});

describe('quick add', () => {
  const base = { person_type: 'Trainer', full_name: ' Sita ', phone: '98', level: '', occupation_id: '', degree: '', course: '' };
  it('saves a name alone', () => {
    expect(quickPerson(base)).toMatchObject({ full_name: 'Sita', qualifications: [] });
  });
  it('records a skill test and a degree', () => {
    const q = quickPerson({ ...base, level: 'Level 2', occupation_id: '7', degree: 'Diploma', course: 'Civil' }).qualifications;
    expect(q).toHaveLength(2);
    expect(q[0]).toMatchObject({ stream: 'Vocational', level: 'Level 2', occupation_id: '7' });
    expect(q[1]).toMatchObject({ stream: 'General', education_level: 'Diploma', title: 'Civil' });
  });
});
