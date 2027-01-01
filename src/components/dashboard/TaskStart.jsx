import { go } from '../../utils/route.js';
import { getSession } from '../../utils/auth.js';

/** What people come here to do, one press from Home. Only the areas this person may open. */
export function tasksFor(session) {
  const admin = session?.role === 'superadmin';
  const tenders = admin || (session?.canAccessTenders !== undefined ? !!session.canAccessTenders : !!session?.canAccessHr);
  const pool = admin || !!session?.canAccessHr;
  const writer = session?.role !== 'viewer';
  return [
    tenders && writer && { icon: 'post_add', label: 'New tender', path: 'tenders/new' },
    tenders && { icon: 'gavel', label: 'Continue a bid', path: 'tenders' },
    pool && writer && { icon: 'person_add', label: 'Add a person', path: 'hr/quick' },
    pool && { icon: 'person_search', label: 'Find who can train', path: 'hr' },
  ].filter(Boolean);
}

export default function TaskStart() {
  const tasks = tasksFor(getSession());
  if (!tasks.length) return null;
  return (
    <nav className="task-start" aria-label="Start a task">
      {tasks.map(t => (
        <button key={t.label} type="button" className="task-start-item" onClick={() => go(t.path)}>
          <span className="material-icons-round" aria-hidden="true">{t.icon}</span>{t.label}
        </button>
      ))}
    </nav>
  );
}
