/**
 * Проверки честной валидации источников через PubMed E-utilities и CrossRef.
 * Сеть не нужна: fetch подменяется моком, кэш и предохранители проверяются явно.
 * Запуск: npm run test:sources
 */
import {
  clearSourceVerificationCache,
  extractSourceIdentifiers,
  normalizeDoi,
  normalizePmid,
  titleSimilarity,
  verifyKnowledgeSource,
  verifyKnowledgeSources,
} from '../server/source-verification.ts';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

let handler = async () => jsonResponse({}, 404);
const requests = [];
globalThis.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), headers: { ...(init.headers || {}) } });
  return handler(String(url), init);
};

/* ------------------------------------------------------------------ */
/* 1. Нормализация PMID, DOI и извлечение идентификаторов              */
/* ------------------------------------------------------------------ */

check('PMId очищается от префикса', normalizePmid('PMID: 12345678') === '12345678');
check('некорректный PMId отбрасывается', normalizePmid('123') === undefined && normalizePmid('abc12345') === undefined);

check(
  'DOI очищается от doi.org-ссылки и префикса',
  normalizeDoi('https://doi.org/10.1000/ABC.123') === '10.1000/ABC.123' &&
    normalizeDoi('doi: 10.1000/xyz123.') === '10.1000/xyz123',
  String(normalizeDoi('doi: 10.1000/xyz123.')),
);
check('некорректный DOI отбрасывается', normalizeDoi('not-a-doi') === undefined && normalizeDoi('10.12/abc') === undefined);

const fromPubmedUrl = extractSourceIdentifiers({ url: 'https://pubmed.ncbi.nlm.nih.gov/34567890/?utm_source=test' });
check('PMId извлекается из ссылки PubMed', fromPubmedUrl.pmid === '34567890', JSON.stringify(fromPubmedUrl));

const fromLegacyPubmed = extractSourceIdentifiers({ url: 'https://www.ncbi.nlm.nih.gov/pubmed/34567891' });
check('PMId извлекается из старой ссылки NCBI', fromLegacyPubmed.pmid === '34567891', JSON.stringify(fromLegacyPubmed));

const fromDoiUrl = extractSourceIdentifiers({ url: 'https://doi.org/10.1000%2Fabc.def' });
check('DOI извлекается из ссылки doi.org', fromDoiUrl.doi === '10.1000/abc.def', JSON.stringify(fromDoiUrl));

const fromPublisherUrl = extractSourceIdentifiers({
  url: 'https://onlinelibrary.wiley.com/doi/full/10.1000/xyz123',
});
check('DOI извлекается из ссылки издателя', fromPublisherUrl.doi === '10.1000/xyz123', JSON.stringify(fromPublisherUrl));

const fromTitle = extractSourceIdentifiers({ title: 'Recovery study (doi:10.1000/title.find)' });
check('DOI извлекается из названия источника', fromTitle.doi === '10.1000/title.find', JSON.stringify(fromTitle));

check(
  'опасная ссылка не считается URL и не даёт идентификаторов',
  (() => {
    const parsed = extractSourceIdentifiers({ url: 'javascript:alert(1)', title: 'Без ссылки' });
    return parsed.url === undefined && parsed.pmid === undefined && parsed.doi === undefined;
  })(),
);

/* ------------------------------------------------------------------ */
/* 2. Схожесть названий                                                */
/* ------------------------------------------------------------------ */

check(
  'точное совпадение названий даёт 1',
  titleSimilarity('Sauna bathing and recovery after exercise', 'Sauna bathing and recovery after exercise') === 1,
);
check(
  'схожесть учитывает стоп-слова и частичное совпадение',
  titleSimilarity(
    'Effects of sauna bathing on recovery after resistance training',
    'Effects of sauna bathing on recovery after resistance training: a randomized trial',
  ) > 0.7,
);
check(
  'разные названия не считаются похожими',
  titleSimilarity('Sauna bathing and recovery', 'Quantum chromodynamics on a lattice') === 0,
);

/* ------------------------------------------------------------------ */
/* 3. PubMed по явному PMID + кэш                                      */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async (url) => {
  if (url.includes('esummary.fcgi') && url.includes('id=12345678')) {
    return jsonResponse({
      result: {
        '12345678': {
          title: 'Sauna bathing and recovery after exercise',
          pubdate: '2023 Mar',
          articleids: [{ idtype: 'doi', value: '10.1000/sauna.2023' }],
        },
      },
    });
  }
  return jsonResponse({}, 404);
};

const pubmedSource = await verifyKnowledgeSource({
  id: 's1',
  title: 'Sauna bathing and recovery after exercise',
  url: 'https://fake.example/sauna',
  pmid: 'PMID: 12345678',
  evidenceLevel: 'moderate',
});
check(
  'PubMed подтверждает PMID и выдаёт каноническую ссылку',
  pubmedSource.verified === true &&
    pubmedSource.verifiedBy === 'pubmed' &&
    pubmedSource.url === 'https://pubmed.ncbi.nlm.nih.gov/12345678/' &&
    pubmedSource.pmid === '12345678' &&
    pubmedSource.doi === '10.1000/sauna.2023' &&
    pubmedSource.year === '2023' &&
    pubmedSource.evidenceLevel === 'moderate',
  JSON.stringify(pubmedSource),
);
check(
  'запрос к PubMed не использует API-ключ',
  requests.length === 1 &&
    requests[0].url.startsWith('https://eutils.ncbi.nlm.nih.gov/') &&
    !requests[0].url.includes('api_key'),
  requests[0]?.url,
);

const beforeCache = requests.length;
const pubmedCached = await verifyKnowledgeSource({
  title: 'Sauna bathing and recovery after exercise',
  pmid: '12345678',
});
check(
  'повторная проверка PMID берётся из кэша',
  pubmedCached.verified === true && requests.length === beforeCache,
  `${beforeCache} -> ${requests.length}`,
);

/* ------------------------------------------------------------------ */
/* 4. CrossRef по явному DOI                                           */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async (url) => {
  if (url.startsWith('https://api.crossref.org/works/10.1000%2Fcrossref.test')) {
    return jsonResponse({
      message: {
        title: ['Exercise and sleep quality in adults'],
        DOI: '10.1000/crossref.test',
        'published-print': { 'date-parts': [[2022, 5]] },
      },
    });
  }
  return jsonResponse({}, 404);
};

const crossrefSource = await verifyKnowledgeSource({
  title: 'Exercise and sleep quality in adults',
  url: 'https://fake.example/paper',
  doi: 'https://doi.org/10.1000/crossref.test',
});
check(
  'CrossRef подтверждает DOI и заменяет ссылку на doi.org',
  crossrefSource.verified === true &&
    crossrefSource.verifiedBy === 'crossref' &&
    crossrefSource.url === 'https://doi.org/10.1000/crossref.test' &&
    crossrefSource.doi === '10.1000/crossref.test' &&
    crossrefSource.year === '2022',
  JSON.stringify(crossrefSource),
);
check(
  'запрос к CrossRef отправляет User-Agent и не требует ключа',
  requests.length === 1 &&
    /GetFit/i.test(requests[0].headers['User-Agent'] || '') &&
    !requests[0].url.includes('api_key'),
  JSON.stringify(requests[0]?.headers),
);

/* ------------------------------------------------------------------ */
/* 5. Поиск по названию: PubMed и CrossRef                             */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
const pubmedTitle = 'Effects of sauna bathing on recovery after resistance training';
handler = async (url) => {
  if (url.includes('esearch.fcgi')) {
    return jsonResponse({ esearchresult: { idlist: ['23456789'] } });
  }
  if (url.includes('esummary.fcgi') && url.includes('id=23456789')) {
    return jsonResponse({
      result: {
        '23456789': {
          title: 'Effects of sauna bathing on recovery after resistance training: a randomized trial',
          pubdate: '2021',
          articleids: [{ idtype: 'doi', value: '10.1000/sauna.rct' }],
        },
      },
    });
  }
  return jsonResponse({}, 404);
};
const pubmedByTitle = await verifyKnowledgeSource({
  title: pubmedTitle,
  url: 'https://blog.example.com/sauna',
});
check(
  'PubMed находит статью по названию и снимает выдуманный URL',
  pubmedByTitle.verified === true &&
    pubmedByTitle.verifiedBy === 'pubmed' &&
    pubmedByTitle.pmid === '23456789' &&
    pubmedByTitle.url === 'https://pubmed.ncbi.nlm.nih.gov/23456789/' &&
    pubmedByTitle.verificationNote === 'Найдено в PubMed по названию',
  JSON.stringify(pubmedByTitle),
);

clearSourceVerificationCache();
requests.length = 0;
const crossrefTitle = 'Creatine supplementation and strength performance';
handler = async (url) => {
  if (url.includes('esearch.fcgi')) {
    return jsonResponse({ esearchresult: { idlist: [] } });
  }
  if (url.startsWith('https://api.crossref.org/works?query.bibliographic=')) {
    return jsonResponse({
      message: {
        items: [
          {
            title: ['Creatine supplementation and strength performance: a meta-analysis'],
            DOI: '10.1000/creatine.meta',
            issued: { 'date-parts': [[2021]] },
          },
        ],
      },
    });
  }
  return jsonResponse({}, 404);
};
const crossrefByTitle = await verifyKnowledgeSource({
  title: crossrefTitle,
  url: 'https://untrusted.example/creatine',
});
check(
  'CrossRef находит статью по названию, если PubMed пуст',
  crossrefByTitle.verified === true &&
    crossrefByTitle.verifiedBy === 'crossref' &&
    crossrefByTitle.doi === '10.1000/creatine.meta' &&
    crossrefByTitle.url === 'https://doi.org/10.1000/creatine.meta' &&
    crossrefByTitle.year === '2021' &&
    crossrefByTitle.verificationNote === 'Найдено в CrossRef по названию',
  JSON.stringify(crossrefByTitle),
);

/* ------------------------------------------------------------------ */
/* 6. Несовпадение явного идентификатора с названием                   */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async (url) => {
  if (url.includes('esummary.fcgi') && url.includes('id=99999999')) {
    return jsonResponse({
      result: {
        '99999999': {
          title: 'Quantum chromodynamics on a lattice',
          pubdate: '1998',
        },
      },
    });
  }
  if (url.includes('esearch.fcgi')) return jsonResponse({ esearchresult: { idlist: [] } });
  if (url.startsWith('https://api.crossref.org/works?query.bibliographic=')) {
    return jsonResponse({ message: { items: [] } });
  }
  return jsonResponse({}, 404);
};
const mismatched = await verifyKnowledgeSource({
  title: 'Sauna improves endurance performance',
  url: 'https://fake.example/endurance',
  pmid: '99999999',
  doi: '10.1000/not.really',
});
check(
  'PMID/DOI с другим названием не подтверждается и теряет ссылки',
  mismatched.verified === false &&
    mismatched.url === undefined &&
    mismatched.pmid === undefined &&
    mismatched.doi === undefined &&
    mismatched.verifiedBy === undefined &&
    /не совпадает/.test(mismatched.verificationNote || ''),
  JSON.stringify(mismatched),
);

/* ------------------------------------------------------------------ */
/* 7. Ничего не найдено: ссылки снимаются                              */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async (url) => {
  if (url.includes('esearch.fcgi')) return jsonResponse({ esearchresult: { idlist: [] } });
  if (url.startsWith('https://api.crossref.org/works?query.bibliographic=')) {
    return jsonResponse({ message: { items: [] } });
  }
  return jsonResponse({}, 404);
};
const notFound = await verifyKnowledgeSource({
  title: 'Unverified claim about cold exposure and fat loss',
  url: 'https://fake.example/post',
  pmid: '11111111',
  doi: '10.1000/does.not.exist',
});
check(
  'неподтверждённый источник помечается и полностью теряет url/pmid/doi',
  notFound.verified === false &&
    notFound.url === undefined &&
    notFound.pmid === undefined &&
    notFound.doi === undefined &&
    !Object.prototype.hasOwnProperty.call(notFound, 'url') &&
    /Не найдено подтверждение/.test(notFound.verificationNote || ''),
  JSON.stringify(notFound),
);

/* ------------------------------------------------------------------ */
/* 8. Недоступность сети и предохранитель                              */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async () => {
  throw new TypeError('fetch failed');
};
const unavailable = await verifyKnowledgeSource({
  title: 'Some article about recovery',
  url: 'https://fake.example/recovery',
  pmid: '33333333',
});
check(
  'при недоступности API источник честно помечается без ссылки',
  unavailable.verified === false &&
    unavailable.url === undefined &&
    unavailable.pmid === undefined &&
    /временно недоступен/.test(unavailable.verificationNote || ''),
  JSON.stringify(unavailable),
);
const attemptsAfterOutage = requests.length;
check('недоступность не кэшируется как «не найдено»', attemptsAfterOutage >= 1, String(attemptsAfterOutage));

const shortCircuited = await verifyKnowledgeSource({ title: 'x', pmid: '44444444' });
check(
  'предохранитель хоста блокирует повторные запросы после сбоя',
  shortCircuited.verified === false && requests.length === attemptsAfterOutage,
  `${attemptsAfterOutage} -> ${requests.length}`,
);

clearSourceVerificationCache();
requests.length = 0;
handler = async () => jsonResponse({}, 429);
const rateLimited = await verifyKnowledgeSource({ title: 'Rate limit check', pmid: '55555555' });
check(
  '429 от API трактуется как временная недоступность без ссылки',
  rateLimited.verified === false &&
    rateLimited.url === undefined &&
    /временно недоступен/.test(rateLimited.verificationNote || ''),
  JSON.stringify(rateLimited),
);

/* ------------------------------------------------------------------ */
/* 9. Массовая проверка и лимит источников                             */
/* ------------------------------------------------------------------ */

clearSourceVerificationCache();
requests.length = 0;
handler = async (url) => {
  if (url.includes('esummary.fcgi') && url.includes('id=12345678')) {
    return jsonResponse({
      result: {
        '12345678': {
          title: 'Sauna bathing and recovery after exercise',
          pubdate: '2023',
          articleids: [{ idtype: 'doi', value: '10.1000/sauna.2023' }],
        },
      },
    });
  }
  return jsonResponse({}, 404);
};
const manySources = Array.from({ length: 17 }, (_, index) => ({
  id: `src_${index}`,
  title: 'Sauna bathing and recovery after exercise',
  pmid: '12345678',
}));
const verifiedMany = await verifyKnowledgeSources(manySources);
check(
  'verifyKnowledgeSources проверяет до 16 источников и снимает лишние',
  verifiedMany.length === 17 &&
    verifiedMany.slice(0, 16).every((source) => source.verified === true) &&
    verifiedMany[16].verified === false &&
    verifiedMany[16].url === undefined &&
    /Слишком много источников/.test(verifiedMany[16].verificationNote || ''),
  JSON.stringify(verifiedMany[16]),
);
check(
  'одинаковые источники в пачке проверяются одним сетевым запросом',
  requests.length === 1,
  String(requests.length),
);
check(
  'пустой список источников не вызывает сеть',
  (await verifyKnowledgeSources([])).length === 0 &&
    (await verifyKnowledgeSources(null)).length === 0 &&
    requests.length === 1,
);

console.log(`\n${failures === 0 ? 'ПРОВЕРКИ ИСТОЧНИКОВ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
