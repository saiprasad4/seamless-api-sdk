/**
 * Defensive readers + result mappers.
 *
 * Seamless responses are inconsistent about camelCase vs snake_case and about
 * which envelope key holds the records (`contacts` / `results` / `data`). These
 * helpers read the first present candidate and never throw on a missing field,
 * so a vendor rename degrades to `null` instead of a crash.
 */

export type Json = Record<string, unknown>;

/** First defined non-empty string (or stringified number) among candidate keys, else null. */
export function pickString(obj: Json, keys: string[]): string | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

export function pickNumber(obj: Json, keys: string[]): number | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && !Number.isNaN(Number(v))) return Number(v);
  }
  return null;
}

export function pickStringArray(obj: Json, keys: string[]): string[] {
  for (const k of keys) {
    const v = obj[k];
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
    if (typeof v === 'string' && v.trim()) return [v.trim()];
  }
  return [];
}

export function asRecordArray(value: unknown): Json[] {
  if (Array.isArray(value)) {
    return value.filter((x): x is Json => typeof x === 'object' && x !== null);
  }
  return [];
}

import type {
  SeamlessCompanyResult,
  SeamlessContactResult,
  SeamlessResearchResult,
} from '../types';

export function mapContact(r: Json): SeamlessContactResult {
  return {
    searchResultId: pickString(r, ['searchResultId', 'search_result_id', 'id']) ?? '',
    firstName: pickString(r, ['firstName', 'first_name']),
    lastName: pickString(r, ['lastName', 'last_name']),
    name: pickString(r, ['name', 'fullName', 'full_name']),
    company: pickString(r, ['company', 'companyName', 'company_name']),
    domain: pickString(r, ['domain', 'companyDomain', 'company_domain']),
    title: pickString(r, ['title', 'jobTitle', 'job_title']),
    seniority: pickString(r, ['seniority']),
    department: pickString(r, ['department']),
    city: pickString(r, ['city', 'contactCity', 'contact_city']),
    state: pickString(r, ['state', 'contactState', 'contact_state']),
    country: pickString(r, ['country', 'contactCountry', 'contact_country']),
    companyRevenue: pickString(r, ['companyRevenue', 'company_revenue', 'revenue']),
    employeeSizeRange: pickString(r, [
      'employeeSizeRange',
      'employee_size_range',
      'companySize',
      'company_size',
    ]),
    industries: pickStringArray(r, ['industries', 'industry']),
    linkedinUrl: pickString(r, ['liUrl', 'linkedinUrl', 'linkedin_url', 'linkedInUrl']),
    raw: r,
  };
}

export function mapCompany(r: Json): SeamlessCompanyResult {
  return {
    companyId: pickString(r, ['companyId', 'company_id', 'id']),
    name: pickString(r, ['name', 'companyName', 'company_name']),
    domain: pickString(r, ['domain', 'companyDomain', 'company_domain']),
    revenueRange: pickString(r, ['revenueRange', 'revenue_range', 'companyRevenue', 'revenue']),
    employeeCount: pickString(r, [
      'employeeCount',
      'employee_count',
      'employeeSizeRange',
      'companySize',
    ]),
    industries: pickStringArray(r, ['industries', 'industry']),
    numContacts: pickNumber(r, ['numContacts', 'num_contacts', 'contactCount']),
    country: pickString(r, ['country']),
    state: pickString(r, ['state']),
    raw: r,
  };
}

const DONE = ['completed', 'complete', 'done', 'success', 'finished'];
const FAILED = ['failed', 'error', 'not_found'];

export function mapResearch(r: Json): SeamlessResearchResult {
  const rawStatus = (pickString(r, ['status', 'state']) ?? '').toLowerCase();
  const email = pickString(r, ['email', 'workEmail', 'work_email']);
  let status: SeamlessResearchResult['status'] = 'pending';
  if (DONE.includes(rawStatus)) status = 'completed';
  else if (FAILED.includes(rawStatus)) status = 'failed';
  else if (email) status = 'completed'; // some responses omit status but include the reveal
  return {
    searchResultId: pickString(r, ['searchResultId', 'search_result_id', 'id']) ?? '',
    requestId: pickString(r, ['requestId', 'request_id']),
    email,
    personalEmail: pickString(r, ['personalEmail', 'personal_email']),
    phone: pickString(r, ['phone', 'phoneNumber', 'phone_number', 'mobile']),
    emailStatus: pickString(r, ['emailStatus', 'email_status']),
    status,
    raw: r,
  };
}
