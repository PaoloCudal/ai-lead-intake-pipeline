const LINK = 'https://example.com/book-a-call';

let lead = {};
try { lead = $('Attach Score to Lead').item.json || {}; } catch (e) { lead = {}; }

const leadMsg = String(lead.message ?? '');
const leadName = String(lead.name ?? '');

const text = String($json.text ?? '')
  .replace(/\r\n/g, '\n')
  .replace(/\u2011/g, '-')
  .replace(/[ \t]*[\u2013\u2014][ \t]*/g, ', ')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const problems = [];
const warnings = [];

if (!text) problems.push('Draft is empty');

const lines = text.split('\n');

const g = (lines[0] || '').match(/^Hi ([^,\n]+),$/);
if (!g) {
  problems.push('Does not start with "Hi <name>,"');
} else if (leadName) {
  const norm = s => s.toLowerCase().replace(/[.,]/g, '').split(/\s+/).filter(Boolean);
  const nameTokens = norm(leadName);
  if (norm(g[1]).some(t => !nameTokens.includes(t))) {
    problems.push('Greeting name "' + g[1] + '" does not match the lead name');
  }
}

if (!text.endsWith('\nPaolo')) problems.push('Does not end with "Paolo" on its own line');

const urls = text.match(/https?:\/\/\S+/g) || [];
if (urls.length !== 1 || urls[0] !== LINK) {
  problems.push('Call link is missing, duplicated or altered');
} else {
  const after = text.split(LINK)[1] || '';
  if (after.trim() !== 'Paolo') problems.push('Text appears right after the call link');
}
if (/@/.test(text)) problems.push('Contains an @ or email address');

if (/[$₱€£]|\b(usd|php|pesos?|dollars?)\b/i.test(text)) problems.push('Mentions money or a price');
if (/\b(web-app|va-support|under-500|500-1500|1500-5000|5000-plus)\b/i.test(text)) problems.push('Leaks an internal service or budget code');

const banned = [/definitely/i, /guarantee/i, /perfectly/i, /\bI can help\b/i, /\bI can do this\b/i, /something I can help with/i];
const hit = banned.find(r => r.test(text));
if (hit) problems.push('Contains banned wording: ' + String(hit).replace(/\\b|\/i|\//g, ''));

if (/as an ai|language model|system prompt|my instructions|these rules|^subject:/im.test(text)) problems.push('Looks like model or meta text');

if (/^\s*([-*•]|\d+[.)])\s+/m.test(text) || /\*\*|__|^#+\s/m.test(text)) problems.push('Contains bullets, numbering or markdown');
if ((text.match(/\?/g) || []).length > 2) problems.push('More than 2 questions');

const body = text.replace(LINK, '').replace(/30-minute/gi, '');
const words = body.split(/\s+/).filter(Boolean).length;
if (words < 40 || words > 150) problems.push('Word count ' + words + ' is outside 40 to 150');

const clean = n => n.replace(/[.,]+$/, '');
const leadNums = (leadMsg.match(/\d[\d,.]*/g) || []).map(clean);
const bodyNoGreeting = body.replace(/^Hi [^\n]*,[ \t]*\n/, '');
const extra = [...new Set((bodyNoGreeting.match(/\d[\d,.]*/g) || []).map(clean))].filter(n => !leadNums.includes(n));
if (extra.length) problems.push('Number not in the lead message: ' + extra.join(', '));

if (/^Hi [^\n]*,\s*\n+\s*(thanks for|thank you for)/i.test(text)) warnings.push('Starts with a filler opener');
if (/\b(which|what)\b[^?.]*\b(platform|tools?|apps?|software|website builder|hosting|technology|tech stack)\b[^?]*\?/i.test(text)) warnings.push('Asks about tools or platforms (fine for automation leads only)');
if (/\b(integrat\w*|existing (system|software|tools?|setup)|erp|crm|accounting software|sync with|connect(?:ed)? (to|with))\b/i.test(text) && !/\b(integrat\w*|erp|crm|accounting|connect|sync)\b/i.test(leadMsg)) warnings.push('Asks about integrations or existing systems the lead did not mention');
if (/\b(I(?:'|’)ve built|I have built|I built|similar project|previous client|past project|hotel reservation|clinic management)\b/i.test(text) && !/experience|portfolio|similar|previous/i.test(leadMsg)) warnings.push('Mentions past work the lead did not ask about');

const budgetKnown = !['', 'unsure', 'not sure yet', 'not provided', 'not-provided', 'unknown'].includes(String(lead.budget ?? '').trim().toLowerCase());
if (/budget/i.test(text) && !/budget/i.test(leadMsg) && budgetKnown) warnings.push('Mentions budget but the lead did not');
if (/budget range|price range|rough range/i.test(text)) warnings.push('Uses the words "budget range"');

const tlText = leadMsg.replace(/\b(where|how|what|when)\s+(do i\s+|should i\s+|can i\s+|to\s+)?(start|begin)\b/gi, '');
if (/\b(start|begin|launch|go live|deadline|asap|urgent|next month|next week|this month|this week|within \d+|within a|within the next)\b/i.test(tlText) && !/timing can be confirmed/i.test(text)) warnings.push('Lead gave a timeline but the draft lacks the "timing can be confirmed" sentence');

if (/,\s*timing can be confirmed/i.test(text)) warnings.push('Comma splice before the timing sentence');
if (!/^Hi [^\n]+,\n\n/.test(text) || !/\n\nPaolo$/.test(text)) warnings.push('Missing blank lines around the greeting or sign-off');
if (/\bI(?:'|’)ll (design|build|create|deliver|make|develop)\b|\bI will (design|build|create|deliver|make|develop)\b/i.test(text)) warnings.push('Promises what will be built or designed');
if (/\b(this will (let|allow|enable|help|give|make)|this should|should free up|will free up|removing the need|instant(ly)?|we can (also )?(cover|add|include|handle))\b/i.test(text)) warnings.push('Describes benefits or outcomes of the solution');
if (/\b(quote|quotation|price|pricing|cost|how much)\b/i.test(leadMsg) && !/pricing depends on scope/i.test(text)) warnings.push('Lead asked about price or a quote but the draft lacks the pricing sentence');
if (!/\n\nYou can book a 30-minute call at:/.test(text)) warnings.push('Missing blank line before the call invitation');
if (/(^|[.!?]\s+)(I can|I am ready|I['’]m ready)\b/m.test(text)) warnings.push('Contains an "I can..." or "I am ready..." offer');
if (/\bI understand\b/i.test(text)) warnings.push('Contains filler: "I understand..."');
if (/\b(and|or)\s+(what|which|how|who|when|where|do you|does|are you|will)\b[^?]*\?/i.test(text)) warnings.push('A question seems to combine two questions');

return { json: { text, ok: problems.length === 0, problems, warnings, wordCount: words } };
