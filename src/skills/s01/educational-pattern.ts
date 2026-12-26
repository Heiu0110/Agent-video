export type EducationalExample = {
  key: string;
  fields: Partial<Record<'vocabulary' | 'ipa' | 'meaning' | 'example' | 'translation' | 'explanation', string>>;
  translationScope?: 'EXAMPLE_SENTENCE' | 'GLOSS';
};

/** Review explicitly classified teaching units without rewriting source or inferring language accuracy. */
export function reviewEducationalPattern(units: readonly EducationalExample[]) {
  const expected = units.length < 2 ? [] : [...new Set(units.flatMap(unit => Object.keys(unit.fields)))]
    .filter(field => units.filter(unit => Boolean(unit.fields[field as keyof EducationalExample['fields']]?.trim())).length > units.length / 2);
  return units.flatMap(unit => {
    const missing = expected.filter(field => !unit.fields[field as keyof EducationalExample['fields']]?.trim());
    const sentencePattern = units.filter(peer => peer.translationScope === 'EXAMPLE_SENTENCE').length > units.length / 2;
    const translationMismatch = sentencePattern && Boolean(unit.fields.example) && unit.translationScope !== 'EXAMPLE_SENTENCE';
    return missing.length || translationMismatch ? [{key:unit.key,missing,translationMismatch,action:'REVIEW_PROPOSED'}] : [];
  });
}
