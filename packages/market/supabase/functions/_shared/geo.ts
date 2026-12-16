/**
 * Italian provinces (ISTAT, 107) with their region, and Spark's macro-areas (`MACRO_AREAS` of
 * lib/inps.ts). The same list is seeded in `market.provinces` (test/geo.test.ts keeps them equal).
 */
export const PROVINCES: [sigla: string, name: string, region: string][] = [
  ["TO", "Torino", "Piemonte"], ["VC", "Vercelli", "Piemonte"], ["NO", "Novara", "Piemonte"], ["CN", "Cuneo", "Piemonte"],
  ["AT", "Asti", "Piemonte"], ["AL", "Alessandria", "Piemonte"], ["BI", "Biella", "Piemonte"], ["VB", "Verbano-Cusio-Ossola", "Piemonte"],
  ["AO", "Aosta", "Valle d'Aosta"],
  ["VA", "Varese", "Lombardia"], ["CO", "Como", "Lombardia"], ["SO", "Sondrio", "Lombardia"], ["MI", "Milano", "Lombardia"],
  ["BG", "Bergamo", "Lombardia"], ["BS", "Brescia", "Lombardia"], ["PV", "Pavia", "Lombardia"], ["CR", "Cremona", "Lombardia"],
  ["MN", "Mantova", "Lombardia"], ["LC", "Lecco", "Lombardia"], ["LO", "Lodi", "Lombardia"], ["MB", "Monza e Brianza", "Lombardia"],
  ["BZ", "Bolzano", "Trentino-Alto Adige"], ["TN", "Trento", "Trentino-Alto Adige"],
  ["VR", "Verona", "Veneto"], ["VI", "Vicenza", "Veneto"], ["BL", "Belluno", "Veneto"], ["TV", "Treviso", "Veneto"],
  ["VE", "Venezia", "Veneto"], ["PD", "Padova", "Veneto"], ["RO", "Rovigo", "Veneto"],
  ["UD", "Udine", "Friuli-Venezia Giulia"], ["GO", "Gorizia", "Friuli-Venezia Giulia"], ["TS", "Trieste", "Friuli-Venezia Giulia"], ["PN", "Pordenone", "Friuli-Venezia Giulia"],
  ["IM", "Imperia", "Liguria"], ["SV", "Savona", "Liguria"], ["GE", "Genova", "Liguria"], ["SP", "La Spezia", "Liguria"],
  ["PC", "Piacenza", "Emilia-Romagna"], ["PR", "Parma", "Emilia-Romagna"], ["RE", "Reggio Emilia", "Emilia-Romagna"], ["MO", "Modena", "Emilia-Romagna"],
  ["BO", "Bologna", "Emilia-Romagna"], ["FE", "Ferrara", "Emilia-Romagna"], ["RA", "Ravenna", "Emilia-Romagna"], ["FC", "Forlì-Cesena", "Emilia-Romagna"],
  ["RN", "Rimini", "Emilia-Romagna"],
  ["MS", "Massa-Carrara", "Toscana"], ["LU", "Lucca", "Toscana"], ["PT", "Pistoia", "Toscana"], ["FI", "Firenze", "Toscana"],
  ["LI", "Livorno", "Toscana"], ["PI", "Pisa", "Toscana"], ["AR", "Arezzo", "Toscana"], ["SI", "Siena", "Toscana"],
  ["GR", "Grosseto", "Toscana"], ["PO", "Prato", "Toscana"],
  ["PG", "Perugia", "Umbria"], ["TR", "Terni", "Umbria"],
  ["PU", "Pesaro e Urbino", "Marche"], ["AN", "Ancona", "Marche"], ["MC", "Macerata", "Marche"], ["AP", "Ascoli Piceno", "Marche"], ["FM", "Fermo", "Marche"],
  ["VT", "Viterbo", "Lazio"], ["RI", "Rieti", "Lazio"], ["RM", "Roma", "Lazio"], ["LT", "Latina", "Lazio"], ["FR", "Frosinone", "Lazio"],
  ["AQ", "L'Aquila", "Abruzzo"], ["TE", "Teramo", "Abruzzo"], ["PE", "Pescara", "Abruzzo"], ["CH", "Chieti", "Abruzzo"],
  ["CB", "Campobasso", "Molise"], ["IS", "Isernia", "Molise"],
  ["CE", "Caserta", "Campania"], ["BN", "Benevento", "Campania"], ["NA", "Napoli", "Campania"], ["AV", "Avellino", "Campania"], ["SA", "Salerno", "Campania"],
  ["FG", "Foggia", "Puglia"], ["BA", "Bari", "Puglia"], ["TA", "Taranto", "Puglia"], ["BR", "Brindisi", "Puglia"], ["LE", "Lecce", "Puglia"],
  ["BT", "Barletta-Andria-Trani", "Puglia"],
  ["PZ", "Potenza", "Basilicata"], ["MT", "Matera", "Basilicata"],
  ["CS", "Cosenza", "Calabria"], ["CZ", "Catanzaro", "Calabria"], ["RC", "Reggio Calabria", "Calabria"], ["KR", "Crotone", "Calabria"], ["VV", "Vibo Valentia", "Calabria"],
  ["TP", "Trapani", "Sicilia"], ["PA", "Palermo", "Sicilia"], ["ME", "Messina", "Sicilia"], ["AG", "Agrigento", "Sicilia"], ["CL", "Caltanissetta", "Sicilia"],
  ["EN", "Enna", "Sicilia"], ["CT", "Catania", "Sicilia"], ["RG", "Ragusa", "Sicilia"], ["SR", "Siracusa", "Sicilia"],
  ["SS", "Sassari", "Sardegna"], ["NU", "Nuoro", "Sardegna"], ["CA", "Cagliari", "Sardegna"], ["OR", "Oristano", "Sardegna"], ["SU", "Sud Sardegna", "Sardegna"],
];

export const MACRO_AREAS: Record<string, string[]> = {
  "nord-ovest": ["Piemonte", "Valle d'Aosta", "Liguria", "Lombardia"],
  "nord-est": ["Trentino-Alto Adige", "Veneto", "Friuli-Venezia Giulia", "Emilia-Romagna"],
  centro: ["Toscana", "Umbria", "Marche", "Lazio"],
  "sud-isole": ["Abruzzo", "Molise", "Campania", "Puglia", "Basilicata", "Calabria", "Sicilia", "Sardegna"],
};

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, " ").trim();
const BY_SIGLA = new Map(PROVINCES.map((p) => [p[0], p]));
const BY_NAME = new Map(PROVINCES.map((p) => [plain(p[1]), p]));

/** Province of a sigla or a province name ("MI", "milano", "Monza Brianza"…), else undefined. */
export function provinceOf(v: unknown) {
  const s = String(v ?? "").trim();
  if (!s) return undefined;
  const p = BY_SIGLA.get(s.toUpperCase()) ?? BY_NAME.get(plain(s)) ?? BY_NAME.get(plain(s).replace(/ e /, " "));
  return p ? { sigla: p[0], name: p[1], region: p[2] } : undefined;
}

export const macroOf = (region: string | undefined) => Object.entries(MACRO_AREAS).find(([, r]) => region && r.includes(region))?.[0];
