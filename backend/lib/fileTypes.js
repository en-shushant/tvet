'use strict';
/** The document types kept in the files store, grouped as the Files tab shows them. `links` says what a file of that type points at. */
const TYPES = [
  { id: 'ocr',              label: 'Company registration (OCR)',  group: 'Registration', column: 'ocr_registration' },
  { id: 'ocr_renewal',      label: 'Company renewal (OCR)',       group: 'Registration', column: 'ocr_renewal', expires: true },
  { id: 'local',            label: 'Local level registration',    group: 'Registration', column: 'local_level_registration' },
  { id: 'local_renewal',    label: 'Local level renewal',         group: 'Registration', column: 'local_level_renewal', expires: true },
  { id: 'vat',              label: 'VAT / PAN registration',      group: 'Tax',          column: 'vat_registration' },
  { id: 'vat_extension',    label: 'VAT date extension',          group: 'Tax',          column: 'vat_extension', expires: true },
  { id: 'tax_clearance',    label: 'Tax clearance',               group: 'Tax',          column: 'tax_clearance_doc', expires: true, links: 'years' },
  { id: 'audit',            label: 'Audit report',                group: 'Tax',          links: 'years' },
  { id: 'ctevt',            label: 'CTEVT affiliation',           group: 'CTEVT',        column: 'ctevt_affiliation', expires: true },
  { id: 'ctevt_renewal',    label: 'CTEVT renewal',               group: 'CTEVT',        column: 'ctevt_renewal', expires: true },
  { id: 'experience',       label: 'Experience letter',           group: 'Experience',   links: 'assignment' },
  { id: 'completion',       label: 'Completion certificate',      group: 'Experience',   links: 'assignment' },
  { id: 'nstb',             label: 'NSTB letter',                 group: 'Skill test',   links: 'nstb' },
  { id: 'other',            label: 'Other',                       group: 'Other' },
];
const TENDER_CATEGORIES = ['Notice', 'Bidding document', 'Addendum', 'BOQ', 'Receipt', 'Other'];
const tenderType = (category) => 'tender_' + String(category || 'other').toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');

const byId = Object.fromEntries(TYPES.map(t => [t.id, t]));
const byColumn = Object.fromEntries(TYPES.filter(t => t.column).map(t => [t.column, t]));
const COLUMNS = Object.keys(byColumn);

module.exports = { TYPES, TENDER_CATEGORIES, tenderType, byId, byColumn, COLUMNS };
