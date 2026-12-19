const freeEmails = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.com.ph', 'yahoo.co.uk',
  'ymail.com', 'rocketmail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me',
  'protonmail.com', 'pm.me', 'gmx.com', 'zoho.com', 'zohomail.com',
  'mail.com', 'yandex.com', 'fastmail.com', 'hey.com'
]);

const twoLevelTlds = new Set([
  'com.ph', 'org.ph', 'net.ph', 'edu.ph', 'gov.ph',
  'co.uk', 'com.au', 'co.nz', 'com.sg', 'co.jp'
]);

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const automatedSender = /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounces?|notifications?)([+._-].*)?$/;
const replyPattern = /^\s*re(\[\d+\])?\s*:/i;
const SERVICES = ['automation', 'web-app', 'va-support', 'other'];
const BUDGETS = ['unsure', 'under-500', '500-1500', '1500-5000', '5000-plus'];
const namePattern = /^\p{L}[\p{L}\p{M}\s.'’-]*$/u;
const strictEmailPattern = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const companyPattern = /^[\p{L}\p{N}\s&.,'’()\/#+-]*$/u;
const letterCount = (s) => (s.match(/\p{L}/gu) || []).length;

return $input.all().map((item, index) => {
  const d = item.json;
  const email = String(d.email ?? '').trim().toLowerCase();
  const emailValid = emailPattern.test(email) && email.length <= 254;
  const domain = emailValid ? email.split('@')[1] : '';
  const localPart = emailValid ? email.split('@')[0] : '';
  const isFree = freeEmails.has(domain);

  const parts = domain.split('.');
  const lastTwo = parts.slice(-2).join('.');
  const rootIndex = twoLevelTlds.has(lastTwo) ? parts.length - 3 : parts.length - 2;
  const root = parts[Math.max(rootIndex, 0)] || '';
  const guessed = domain && !isFree
    ? root.split('-').filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    : '';

  const errors = [];
  if (!emailValid) errors.push('invalid email');
  if (emailValid && automatedSender.test(localPart)) errors.push('automated sender');
  if (String(d.name ?? '').trim().length < 2) errors.push('missing name');
  if (String(d.message ?? '').trim().length < 10) errors.push('message too short');
  if (String(d.source ?? '').toLowerCase() === 'gmail' && replyPattern.test(String(d.message ?? ''))) {
    errors.push('reply to existing thread');
  }

  // Website leads only. Gmail names come from email headers, so they are not held to these rules.
  if (String(d.source ?? '').toLowerCase() === 'website') {
    const name = String(d.name ?? '').replace(/\s+/g, ' ').trim();
    const company = String(d.company ?? '').trim();
    const budget = String(d.budget ?? '').trim();

    if (name && !namePattern.test(name)) errors.push('invalid name characters');
    else if (name && letterCount(name) < 2) errors.push('name needs at least 2 letters');
    if (emailValid && !strictEmailPattern.test(email)) errors.push('invalid email format');
    if (company && !companyPattern.test(company)) errors.push('invalid company characters');
    if (!SERVICES.includes(String(d.service ?? ''))) errors.push('invalid service');
    if (budget && !BUDGETS.includes(budget)) errors.push('invalid budget');
    if (!/\p{L}/u.test(String(d.message ?? ''))) errors.push('message has no words');
  }

  return {
    json: {
      ...d,
      email,
      parsed_domain: domain,
      is_free_email: isFree,
      guessed_company: guessed,
      valid: errors.length === 0,
      validation_errors: errors
    },
    pairedItem: { item: index }
  };
});
