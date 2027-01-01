// lib/ruleHolders.js — give a degree or TOT rule to everyone whose record names it.
//
// Who can train what is worked out from the rule a qualification is linked to, so a person
// who holds the degree but is not linked (saved before the rule existed, or linked to a rule
// since deleted) would not change when the rule does. Saving a rule links them.

const NAME = (col) => `lower(regexp_replace(btrim(coalesce(${col}, '')), '\\s+', ' ', 'g'))`;

/** @returns how many qualifications were newly linked to the rule. */
async function linkRuleHolders(db, ruleId) {
  const { rowCount } = await db.query(`
    UPDATE hr_qualifications q SET rule_id = r.id
      FROM hr_qualification_rules r
     WHERE r.id = $1 AND r.is_active AND r.kind IN ('Academic', 'TOT')
       AND ${NAME('r.name')} <> '' AND ${NAME('q.title')} = ${NAME('r.name')}
       AND coalesce(q.kind, 'Academic') = r.kind
       AND coalesce(q.stream, 'General') <> 'Vocational'
       AND coalesce(q.education_level, '') NOT IN ('SLC/SEE', '+2/HSEB')
       AND (coalesce(r.qual_level, '') = '' OR coalesce(q.education_level, '') IN ('', r.qual_level))
       -- Never taken from another rule somebody has set up: only from none, a deleted one,
       -- or an automatic one nobody has given any trades.
       AND (q.rule_id IS NULL OR EXISTS (
             SELECT 1 FROM hr_qualification_rules o
              WHERE o.id = q.rule_id AND o.id <> r.id
                AND (NOT o.is_active OR (o.auto_created AND o.grant_scope = 'occupations'
                     AND NOT EXISTS (SELECT 1 FROM hr_rule_occupations x WHERE x.rule_id = o.id)))))`, [ruleId]);
  return rowCount;
}

module.exports = { linkRuleHolders };
