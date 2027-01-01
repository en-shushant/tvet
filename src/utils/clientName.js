/** The client's name as a notice prints it: one to four lines, e.g. ministry, department, office. */
export const MAX_CLIENT_LINES = 4;

export const clientNameLines = (v) => String(v ?? '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, MAX_CLIENT_LINES);

/** Holds typing to four lines, without tidying what is still being typed. */
export const limitClientName = (v) => String(v ?? '').split('\n').slice(0, MAX_CLIENT_LINES).join('\n');
