/**
 * Shared OCR / Search normalization and fuzzy medicine matcher.
 * Works on both server (/api/medicines) and client (Upload Tablet Photo matching).
 */

export interface MatchableMedicine {
  id?: number;
  name: string;
  genericName: string;
  activeIngredient: string;
  strength?: string;
  dosageForm?: string;
  category?: string;
  usedFor?: string;
  symptoms?: string[];
  manufacturer?: string;
}

export interface MedicineMatch<T extends MatchableMedicine> {
  medicine: T;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  matchedBy: string;
}

const NOISE_WORDS = new Set([
  'mg',
  'mcg',
  'ug',
  'gm',
  'g',
  'ml',
  'iu',
  'ip',
  'bp',
  'usp',
  'tab',
  'tabs',
  'tablet',
  'tablets',
  'cap',
  'caps',
  'capsule',
  'capsules',
  'syrup',
  'syr',
  'susp',
  'suspension',
  'drops',
  'drop',
  'eye',
  'ear',
  'nasal',
  'gel',
  'cream',
  'ointment',
  'oint',
  'lotion',
  'spray',
  'inhaler',
  'rotacap',
  'sachet',
  'powder',
  'oral',
  'solution',
  'sol',
  'strip',
  'pack',
  'box',
  'film',
  'coated',
  'fc',
  'sustained',
  'extended',
  'delayed',
  'release',
  'chewable',
  'dispersible',
  'effervescent',
  'sr',
  'xr',
  'er',
  'dr',
  'cr',
  'mr',
  'pr',
  'od',
  'bd',
  'tds',
  'duo',
  'plus',
  'forte',
  'advance',
  'extra',
  'fast',
  'hydrochloride',
  'hcl',
  'sodium',
  'potassium',
  'magnesium',
  'calcium',
  'succinate',
  'sulphate',
  'sulfate',
  'maleate',
  'fumarate',
  'tartrate',
  'trihydrate',
  'dihydrate',
  'besylate',
  'mesylate',
  'acetate',
  'citrate',
  'nitrate',
  'phosphate',
  'monohydrate',
  'anhydrous',
  'usp',
  'rx',
  'otc',
  'with',
  'for',
  'the',
  'and',
  'of',
  'in',
]);

// Rich brand <-> generic <-> synonym alias table covering common Indian pharmacy strips
const ALIAS_GROUPS: string[][] = [
  ['dolo', 'dolo 650', 'crocin', 'calpol', 'pacimol', 'pyrigesic', 'sumo l', 'tylenol', 'paracetamol', 'acetaminophen', 'pcm'],
  ['brufen', 'ibugesic', 'advil', 'motrin', 'ibuprofen'],
  ['combiflam', 'ibugesic plus', 'ibuprofen paracetamol'],
  ['voveran', 'volini', 'voltaren', 'diclofenac', 'diclo', 'reactin'],
  ['zerodol', 'zerodol sp', 'zerodol p', 'hifenac', 'aceclofenac'],
  ['naprosyn', 'naproxen', 'aleve'],
  ['ecosprin', 'disprin', 'aspirin', 'acetylsalicylic'],
  ['zyrtec', 'okacet', 'alerid', 'cetzine', 'cetirizine', 'cetrizine'],
  ['levocet', 't cz', 'xyza', 'vozet', 'levocetirizine', 'levocetrizine'],
  ['allegra', 'fexofenadine', 'altiva', 'histafree'],
  ['avil', 'pheniramine'],
  ['montair lc', 'montek lc', 'montelukast', 'telekast l'],
  ['sinarest', 'cheston cold', 'wikoryl', 'solvin cold', 'phenylephrine'],
  ['omez', 'omez d', 'ocid', 'omizac', 'prilosec', 'omeprazole'],
  ['pan d', 'pan 40', 'pantocid', 'pantop', 'pantoprazole', 'pantaprazole', 'domperidone'],
  ['rabicip', 'razo', 'rabeloc', 'rabeprazole', 'rabekind'],
  ['nexpro', 'sompraz', 'esomeprazole'],
  ['rantac', 'aciloc', 'zinetac', 'ranitidine'],
  ['digene', 'gelusil', 'mucaine', 'antacid', 'simethicone'],
  ['eno', 'fruit salt', 'sodium bicarbonate'],
  ['mox', 'amoxil', 'novamox', 'almox', 'amoxicillin', 'amoxycillin'],
  ['augmentin', 'clavam', 'moxikind cv', 'amoxyclav', 'clavulanic', 'clavulanate'],
  ['azithral', 'azee', 'zithromax', 'azithromycin', 'azithromicin'],
  ['taxim o', 'zifi', 'cefixime', 'mahacef'],
  ['ciplox', 'cifran', 'ciprofloxacin', 'cipro'],
  ['doxy', 'doxt', 'doxycycline', 'doxycyclin'],
  ['flagyl', 'metrogyl', 'metronidazole'],
  ['oflox', 'zenflox', 'ofloxacin'],
  ['glycomet', 'glucophage', 'cetapin', 'metformin', 'metformn'],
  ['amaryl', 'glimy', 'glimepiride'],
  ['januvia', 'istavel', 'sitagliptin'],
  ['telma', 'telvas', 'telsar', 'telmisartan'],
  ['amlong', 'stamlo', 'amlokind', 'norvasc', 'amlodipine'],
  ['losar', 'repace', 'losartan'],
  ['aten', 'tenormin', 'atenolol'],
  ['metolar', 'betaloc', 'metoprolol'],
  ['atorva', 'lipitor', 'storvas', 'tonact', 'atorvastatin'],
  ['rosuvas', 'crestor', 'rozavel', 'rosuvastatin'],
  ['clopitab', 'plavix', 'deplatt', 'clopidogrel'],
  ['suminat', 'sumatriptan', 'imitrex'],
  ['vertin', 'stugeron', 'betahistine'],
  ['thyronorm', 'eltroxin', 'levothyroxine', 'synthroid'],
  ['benadryl', 'diphenhydramine'],
  ['ascoril', 'ascoril ls', 'ambrodil', 'mucolite', 'ambroxol', 'levosalbutamol'],
  ['grilinctus', 'alex', 'corex', 'dextromethorphan'],
  ['cremaffin', 'cremaffin plus', 'milk of magnesia', 'picosulfate'],
  ['duphalac', 'looZ', 'lactulose'],
  ['electral', 'enerzal', 'ors', 'oral rehydration'],
  ['emset', 'ondem', 'zofran', 'ondansetron', 'vomikind'],
  ['eldom', 'domstal', 'domperidone'],
  ['imodium', 'loperamide', 'lopamide', 'eldoper'],
  ['meftal spas', 'meftal', 'drotin', 'cyclopam', 'mefenamic', 'dicyclomine'],
  ['asthalin', 'ventolin', 'salbutamol', 'albuterol'],
  ['budecort', 'pulmicort', 'budesonide'],
  ['foracort', 'symbicort', 'formoterol budesonide'],
  ['refresh tears', 'refresh', 'tears naturale', 'carboxymethylcellulose', 'cmc'],
  ['moxicip', 'vigamox', 'moxifloxacin eye'],
  ['otrivin', 'otrivin oxy', 'oxymetazoline'],
  ['nasivion', 'xylometazoline'],
  ['d rise', 'drise', 'calcirol', 'uprise d3', 'vitamin d3', 'cholecalciferol'],
  ['shelcal', 'cipcal', 'gemcal', 'calcium vitamin d3'],
  ['becosules', 'b complex', 'vitamin b complex', 'becosule'],
  ['neurobion', 'neurobion forte', 'methylcobalamin', 'vitamin b12'],
  ['limcee', 'celin', 'vitamin c', 'ascorbic acid'],
  ['zincovit', 'revital', 'supradyn', 'multivitamin'],
  ['autrin', 'fefol', 'orofur', 'ferrous', 'iron folic'],
  ['folvite', 'folic acid', 'vitamin b9'],
  ['betadine', 'povidone iodine', 'wockadine'],
  ['soframycin', 'framycetin'],
  ['candid', 'canesten', 'clotrimazole'],
  ['t bact', 'mupirocin', 'bactroban'],
  ['moov', 'iodex', 'diclofenac gel'],
];

const TOKEN_TO_ALIASES = new Map<string, Set<string>>();
for (const group of ALIAS_GROUPS) {
  const normalizedGroup = group.map((g) => g.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim());
  for (const term of normalizedGroup) {
    const existing = TOKEN_TO_ALIASES.get(term) ?? new Set<string>();
    for (const other of normalizedGroup) existing.add(other);
    TOKEN_TO_ALIASES.set(term, existing);
  }
}

export function cleanRawText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[()[\]{},.;:!?/\\|+_–—'"®™]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripNoiseTokens(raw: string): string {
  const cleaned = cleanRawText(raw);
  const tokens = cleaned
    .split(' ')
    .map((tok) => tok.trim())
    .filter((tok) => {
      if (!tok) return false;
      // Strip compact dosage patterns like "500mg", "10ml", "60000iu", "0.5%"
      if (/^\d+(mg|mcg|ug|gm|g|ml|iu|%)$/.test(tok)) return false;
      if (NOISE_WORDS.has(tok)) return false;
      return true;
    });
  return tokens.join(' ');
}

export function extractTextTokens(raw: string): string[] {
  const stripped = stripNoiseTokens(raw);
  return stripped
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
}

export function extractNumberTokens(raw: string): string[] {
  const matches = raw.toLowerCase().match(/\d+/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function expandAliasesForMedicine(med: MatchableMedicine): string[] {
  const baseHay = cleanRawText(`${med.name} ${med.genericName} ${med.activeIngredient}`);
  const baseTokens = new Set(baseHay.split(' ').filter(Boolean));
  const out = new Set<string>();
  for (const [aliasKey, group] of TOKEN_TO_ALIASES.entries()) {
    if (aliasKey.length < 2) continue;
    const isHit =
      aliasKey.length >= 4
        ? baseHay.includes(aliasKey) || baseTokens.has(aliasKey)
        : baseTokens.has(aliasKey);
    if (isHit) {
      for (const item of group) out.add(item);
    }
  }
  return Array.from(out);
}

export function matchMedicines<T extends MatchableMedicine>(
  rawQuery: string,
  catalog: T[],
  options?: { minScore?: number; maxResults?: number },
): MedicineMatch<T>[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return catalog.map((medicine) => ({
      medicine,
      score: 100,
      confidence: 'high' as const,
      matchedBy: 'all',
    }));
  }

  const rawNorm = cleanRawText(trimmed);
  const strippedQuery = stripNoiseTokens(trimmed);
  const queryTokens = extractTextTokens(trimmed);
  const queryNumbers = extractNumberTokens(trimmed);

  // Also expand query aliases (e.g. searching "Calpol" or "Tylenol" finds "Paracetamol" / "Dolo 650")
  const expandedQueryTerms = new Set<string>();
  if (rawNorm) expandedQueryTerms.add(rawNorm);
  if (strippedQuery) expandedQueryTerms.add(strippedQuery);
  for (const [aliasKey, group] of TOKEN_TO_ALIASES.entries()) {
    if (
      aliasKey === rawNorm ||
      aliasKey === strippedQuery ||
      (aliasKey.length >= 4 && queryTokens.includes(aliasKey))
    ) {
      for (const item of group) expandedQueryTerms.add(item);
    }
  }

  const minScore = options?.minScore ?? 28;
  const results: MedicineMatch<T>[] = [];

  for (const med of catalog) {
    const rawName = cleanRawText(med.name);
    const strippedName = stripNoiseTokens(med.name);
    const rawGeneric = cleanRawText(med.genericName);
    const rawActive = cleanRawText(med.activeIngredient);
    const rawStrength = cleanRawText(med.strength ?? '');
    const rawCategory = cleanRawText(med.category ?? '');
    const rawUsedFor = cleanRawText(med.usedFor ?? '');
    const rawSymptoms = cleanRawText((med.symptoms ?? []).join(' '));
    const medAliases = expandAliasesForMedicine(med);
    const aliasText = medAliases.join(' ');

    const fullHay = [rawName, rawGeneric, rawActive, aliasText, rawCategory, rawUsedFor, rawSymptoms]
      .filter(Boolean)
      .join(' ');
    const hayTokens = Array.from(
      new Set([
        ...extractTextTokens(med.name),
        ...extractTextTokens(med.genericName),
        ...extractTextTokens(med.activeIngredient),
        ...extractTextTokens(aliasText),
        ...extractTextTokens(rawSymptoms),
      ]),
    );
    const coreTokens = Array.from(
      new Set([
        ...extractTextTokens(med.name),
        ...extractTextTokens(med.genericName),
        ...extractTextTokens(med.activeIngredient),
        ...extractTextTokens(aliasText),
      ]),
    );

    let score = 0;
    let matchedBy = '';

    // 1. Direct exact / substring match on primary fields
    if (rawName === rawNorm || strippedName === strippedQuery) {
      score = Math.max(score, 120);
      matchedBy = 'exact name';
    } else if (rawNorm.length >= 2 && (rawName.includes(rawNorm) || (strippedQuery.length >= 2 && rawName.includes(strippedQuery)))) {
      score = Math.max(score, 100);
      matchedBy = 'name';
    } else if (rawNorm.length >= 3 && (rawGeneric.includes(rawNorm) || rawActive.includes(rawNorm))) {
      score = Math.max(score, 95);
      matchedBy = 'ingredient';
    } else if (
      strippedQuery.length >= 3 &&
      (rawGeneric.includes(strippedQuery) || rawActive.includes(strippedQuery))
    ) {
      score = Math.max(score, 90);
      matchedBy = 'ingredient';
    } else if (rawNorm.length >= 2 && fullHay.includes(rawNorm)) {
      score = Math.max(score, 80);
      matchedBy = rawSymptoms.includes(rawNorm) ? 'symptom' : 'alias';
    } else if (strippedQuery.length >= 3 && fullHay.includes(strippedQuery)) {
      score = Math.max(score, 76);
      matchedBy = 'alias';
    }

    // 2. Alias expansion match
    if (score < 70 && expandedQueryTerms.size > 0) {
      for (const qTerm of expandedQueryTerms) {
        if (qTerm.length < 3) continue;
        if (rawName.includes(qTerm) || rawGeneric.includes(qTerm) || rawActive.includes(qTerm)) {
          score = Math.max(score, 74);
          matchedBy = matchedBy || `alias (${qTerm})`;
        } else if (medAliases.includes(qTerm)) {
          score = Math.max(score, 72);
          matchedBy = matchedBy || `alias (${qTerm})`;
        }
      }
    }

    // 3. Token overlap + fuzzy OCR Levenshtein matching
    if (queryTokens.length > 0) {
      let exactHits = 0;
      let fuzzyHits = 0;

      for (const qt of queryTokens) {
        if (coreTokens.includes(qt)) {
          exactHits += 1;
          continue;
        }
        if (hayTokens.includes(qt)) {
          exactHits += 0.8;
          continue;
        }
        if (qt.length >= 4 && coreTokens.some((ct) => ct.includes(qt) || qt.includes(ct))) {
          exactHits += 0.65;
          continue;
        }
        // Fuzzy distance tolerant to OCR glitches (e.g. "dol0", "paracetmol", "azithromicin")
        const maxDist = qt.length >= 8 ? 2 : qt.length >= 4 ? 1 : 0;
        if (maxDist > 0) {
          const bestFuzzy = coreTokens.some((ct) => {
            if (Math.abs(ct.length - qt.length) > maxDist) return false;
            return levenshtein(qt, ct) <= maxDist;
          });
          if (bestFuzzy) {
            fuzzyHits += 1;
          }
        }
      }

      const totalWeighted = exactHits + fuzzyHits * 0.8;
      if (totalWeighted > 0) {
        const ratio = totalWeighted / queryTokens.length;
        const tokenScore = Math.round(ratio * 68 + (exactHits > 0 ? 12 : 4));
        if (tokenScore > score) {
          score = tokenScore;
          matchedBy = fuzzyHits > 0 && exactHits === 0 ? 'fuzzy OCR match' : 'keyword match';
        }
      }
    }

    // 4. Strength / dosage number bonus (e.g. "650" favors Dolo 650 over Crocin 500)
    if (score > 0 && queryNumbers.length > 0) {
      const medNumbers = extractNumberTokens(`${rawName} ${rawStrength}`);
      const hasNumMatch = queryNumbers.some((n) => medNumbers.includes(n));
      if (hasNumMatch) {
        score += 10;
      }
    }

    if (score >= minScore) {
      const confidence: 'high' | 'medium' | 'low' =
        score >= 78 ? 'high' : score >= 48 ? 'medium' : 'low';
      results.push({ medicine: med, score, confidence, matchedBy });
    }
  }

  results.sort((a, b) => b.score - a.score || a.medicine.name.localeCompare(b.medicine.name));

  if (options?.maxResults) {
    return results.slice(0, options.maxResults);
  }
  return results;
}
