/** The client's name as a notice prints it: one to four lines, e.g. ministry, department, office. */
export const MAX_CLIENT_LINES = 4;

export const clientNameLines = (v) => String(v ?? '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, MAX_CLIENT_LINES);

/** Holds typing to four lines, without tidying what is still being typed. */
export const limitClientName = (v, max = MAX_CLIENT_LINES) => String(v ?? '').split('\n').slice(0, max).join('\n');

/** The recipient's office may also carry two lines above the client's name and two below it. */
export const MAX_OFFICE_LINES = MAX_CLIENT_LINES + 4;
