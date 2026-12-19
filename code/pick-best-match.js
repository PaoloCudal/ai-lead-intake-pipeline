const leads = $('Has Business Domain?').all(0);
const candidates = $input.all().map(i => i.json).filter(r => r.domain);

return leads.map(lead => {
  const l = lead.json;
  const match = candidates.find(r => r.domain === l.parsed_domain);

  return {
    json: {
      ...l,
      ...(match
        ? { enrichment_status: 'matched', company_name: match.name, company_domain: match.domain }
        : { enrichment_status: 'not_found' })
    }
  };
});
