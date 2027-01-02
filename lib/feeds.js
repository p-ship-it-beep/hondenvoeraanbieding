// Gedeelde feedlogica: ophalen, parsen, filteren en indelen van affiliate productfeeds.
// Gebruikt door scripts/build-data.js (dagelijkse build) en netlify/functions/deals.js (debug).

const zlib = require("zlib");
const { promisify } = require("util");
const { verpakking } = require("./verpakking");
const gunzip = promisify(zlib.gunzip);
const inflateRaw = promisify(zlib.inflateRaw);

// Alle feeds tonen ook producten zonder korting: de site is een prijsvergelijker.
// minKorting staat per feed zodat je het later per winkel kunt aanscherpen.
const FEEDS = [
  { winkel: "zooplus",    naam: "Zooplus",      env: "FEED_ZOOPLUS",    type: "csv", minKorting: 0 },
  { winkel: "brekz",      naam: "Brekz",        env: "FEED_BREKZ",      type: "csv", minKorting: 0 },
  // Awin. De feed heeft geen categorieën: het dier komt uit de winkellink en de omschrijving (dierUitTekst)
  { winkel: "medpets",    naam: "Medpets",      env: "FEED_MEDPETS",    type: "csv", minKorting: 0, dierUitTekst: true },
  { winkel: "petsplace",  naam: "Petsplace",    env: "FEED_PETSPLACE",  type: "xml", minKorting: 0 },
  { winkel: "bitiba",     naam: "Bitiba",       env: "FEED_BITIBA",     type: "csv", minKorting: 0 },
  { winkel: "bol",        naam: "Bol.com",      env: "FEED_BOL",        type: "csv", minKorting: 0 },
  { winkel: "joybuy",     naam: "Joybuy",       env: "FEED_JOYBUY",     type: "csv", minKorting: 0 },
  { winkel: "bella-duke", naam: "Bella & Duke", env: "FEED_BELLA_DUKE", type: "csv", minKorting: 0 },
  { winkel: "wooof",      naam: "WOOOF",        env: "FEED_WOOOF",      type: "xml", minKorting: 0 },
  { winkel: "just-russel", naam: "Just Russel", env: "FEED_JUSTRUSSEL", type: "csv", minKorting: 0 },
  { winkel: "petgamma",   naam: "Petgamma",     env: "FEED_PETGAMMA",   type: "csv", minKorting: 0 }, // Daisycon
  { winkel: "plein",      naam: "Plein.nl",     env: "FEED_PLEIN",      type: "xml", minKorting: 0 }, // Daisycon
  // TradeTracker. Eén aanbieding staat voor meerdere maten en de naam noemt meestal geen gewicht: koppelen
  // alleen op EAN (zie lib/producten.js, alleenEan)
  { winkel: "dierenwinkelxl", naam: "DierenwinkelXL", env: "FEED_DIERENWINKELXL", type: "csv", minKorting: 0, alleenEan: true },
].map(f => ({ ...f, url: process.env[f.env] || "" }));

// Winkels zonder affiliate feed, gevuld door een eigen crawler (scripts/crawl-winkel.js).
// Links krijgen UTM-codes, zodat de winkel ons verkeer in de eigen statistieken ziet.
// Krijgt zo'n winkel later wél een affiliate feed (env-variabele ingesteld), dan gebruiken
// we die en negeren we het crawlbestand, zodat producten niet dubbel staan.
const UTM = "utm_source=hondenvoerdeal.nl&utm_medium=referral&utm_campaign=prijsvergelijking";
for (const [winkel, naam, env] of [
  ["huisdierenbazaar", "Huisdierenbazaar", "FEED_HUISDIERENBAZAAR"],
  ["pharmapets", "Pharmapets", "FEED_PHARMAPETS"],
]) {
  if (process.env[env]) {
    FEEDS.push({ winkel, naam, env, type: "csv", minKorting: 0, url: process.env[env] });
  } else {
    const bestand = require("path").join(__dirname, "..", "extern", `${winkel}.json`);
    FEEDS.push({ winkel, naam, env, type: "bestand", minKorting: 0, merkenUitFeed: true, bestand, utm: UTM,
                 url: require("fs").existsSync(bestand) ? "bestand" : "" });
  }
}

// ── HONDENVOER HERKENNEN ──

const VOER_DIRECT = [
  "hondenvoer", "dog food", "hondensnack", "kibble", "brokjes", "droogvoer", "natvoer", "canin", "hondenvoeding",
  "large breed", "medium breed", "small breed", "mini breed", "maxi breed", "giant breed", "all breed",
  "complete dog", "adult dog", "puppy food", "dog treat", "dog snack",
];
// "voor honden", "für hunde" e.d. staan hier bewust niet meer in: die stonden ook bij vlooienmiddelen
// en speelgoed. Zulke producten moeten nu ook een voedingswoord bevatten (zie VOER_INGREDIENTEN).

const VOER_UITSLUIT = [
  "lego", "schleich", "playmobil", "pokemon", "brewdog", "hondashi", "bulldog sauce", "speelgoed", "figurine", "figuur", "robot hond",
  // verzorging, medicijnen en accessoires
  "spot-on", "spot on", "pipet", "vlooien", "tegen teken", "tekenband", "tekenmiddel", "ontworm", "wormkuur",
  "shampoo", "halsband", "hondenriem", "looplijn", "tuigje", "hondenmand", "speeltje", "kauwspeelgoed",
  // zooplus verkoopt een blikdeksel van €2,29 onder de naam van het voer ("... 6 x 800 g Om luchtdicht af te sluiten: ...")
  "blikdeksel", "om luchtdicht af te sluiten",
  // zooplus zet bijverkoop in de feed onder de naam van een ander product: "Rocco Junior 6 x 400 g Hondenvoer
  // Bestel ook snacks: Rocco Chings Kipfilet 250 g" voor €4,99 is de snack, niet het voer. Ook "Bestel ook natvoer:".
  "bestel ook ",
];

// Proef- en testverpakkingen: niet los te koop
const PROEF = /proefverpakking|probeerverpakking|proefzak|\bsample\b|\btester\b/i;
// Gratis proefzakjes (Zooplus: "100 g GRATIS!" voor €0,19). Alleen onder €2, zodat acties
// als "12 kg + 2 kg gratis" blijven staan.
const isGratisProefje = (naam, prijs) => /\bgratis\b/i.test(naam) && prijs < 2;

const VOER_INGREDIENTEN = [
  /\bvoer\b/, /snack/, /treat\b/, /traktatie/, /knabbel/,
  /\bvlees\b/, /\bkip\b/, /\brund\b/, /\blam\b/, /zalm/, /\bvis\b/,
  /\bchicken\b/, /\bbeef\b/, /\bsalmon\b/, /\blamb\b/, /\bfish\b/,
  /pat[eé]/, /\bbrok/, /recept/, /ingredi/, /grain/, /graanvrij/, /\bmeat/,
  /\bhond-voeding\b/, // categorie bij DierenwinkelXL; hun namen noemen vaak geen voer ("Acana Classic - Red Meat Recipe")
];

// ── MERKEN ──
// Sleutel = schrijfwijze in feed (kleine letters), waarde = slug. Matcht op hele woorden.
const MERK_MAP = {
  "royal canin": "royal-canin", "royalcanin": "royal-canin",
  "hill's": "hills", "hills": "hills", "hill’s": "hills",
  "purina pro plan": "purina", "pro plan": "purina", "proplan": "purina",
  "purina one": "purina-one",
  "beneful": "purina-beneful",
  "dog chow": "purina-dog-chow",
  "eukanuba": "eukanuba",
  "pedigree": "pedigree",
  "iams": "iams",
  "josera": "josera",
  "frolic": "frolic",
  "edgard & cooper": "edgard-cooper", "edgard and cooper": "edgard-cooper", "edgard cooper": "edgard-cooper", "edgard": "edgard-cooper",
  "bella & duke": "bella-duke", "bella and duke": "bella-duke", "bella duke": "bella-duke",
  "bonzo": "bonzo",
  "perfect fit": "perfect-fit", "perfectfit": "perfect-fit",
  "chappi": "chappi",
  "vitakraft": "vitakraft",
  "cesar": "cesar",
  "butcher's": "butchers", "butchers": "butchers",
  "winalot": "winalot",
  "goodboy": "goodboy", "good boy": "goodboy",
  "meatyway": "meatyway", "meaty way": "meatyway",
  // Populair in Nederland
  "prins": "prins",
  "renske": "renske",
  "cavom": "cavom",
  "farm food": "farm-food", "farmfood": "farm-food",
  "carnibest": "carnibest",
  "kivo": "kivo",
  "smølke": "smolke", "smolke": "smolke",
  "hobbydog": "hobbydog",
  "arden grange": "arden-grange",
  "natural greatness": "natural-greatness",
  "profine": "profine",
  "essential foods": "essential-foods",
  "alpha spirit": "alpha-spirit",
  "wooof": "wooof",
  "just russel": "just-russel", "justrussel": "just-russel",
  "brekz": "brekz",
  // Gevonden in de feeds (build-rapport, december 2026)
  "wolf of wilderness": "wolf-of-wilderness",
  "briantos": "briantos",
  "natural trainer": "natural-trainer",
  "trixie": "trixie",
  "8in1": "8in1", "8 in 1": "8in1",
  "bosch hpc": "bosch", "bosch tiernahrung": "bosch", "bosch": "bosch",
  "biofood": "biofood",
  "boxby": "boxby",
  "dokas": "dokas",
  "nature's variety": "natures-variety", "natures variety": "natures-variety",
  "mac's": "macs", "macs": "macs",
  "granatapet": "granatapet",
  "dibo": "dibo",
  "hardys": "hardys", "hardy's": "hardys",
  "lucky jim": "lucky-jim",
  "affinity advance": "advance", "advance": "advance",
  "affinity ultima": "ultima",
  "virbac": "virbac",
  "euro premium": "euro-premium",
  "fokker": "fokker",
  "carocroc": "carocroc",
  "rosie's farm": "rosies-farm", "rosies farm": "rosies-farm",
  "fleischeslust": "fleischeslust",
  "dolina noteci": "dolina-noteci",
  "forza10": "forza10", "forza 10": "forza10",
  "seberus": "seberus",
  "tiaki": "tiaki",
  "opti life": "opti-life", "optilife": "opti-life",
  "bozita": "bozita",
  "canex": "canex", "hobbyfirst": "canex",
  "chewies": "chewies",
  "lukos": "lukos",
  "braaaf": "braaaf",
  "calibra": "calibra",
  "wiejska zagroda": "wiejska-zagroda",
  "arquivet": "arquivet",
  "fitmin": "fitmin",
  "greenwoods": "greenwoods",
  "whimzees": "whimzees",
  "green petfood": "green-petfood",
  "dog's love": "dogs-love",
  "garden bites": "garden-bites",
  "almo nature": "almo-nature",
  "burns": "burns",
  "josidog": "josidog",
  "denkadog": "denkadog",
  "luposan": "luposan",
  "larsson farm": "larsson-farm",
  "arion": "arion",
  "soopa": "soopa",
  "monge": "monge",
  "wellness core": "wellness-core",
  "prolife": "prolife",
  "pan mięsko": "pan-miesko", "pan miesko": "pan-miesko",
  "smartbones": "smartbones",
  "simpsons premium": "simpsons",
  "herrmann's": "herrmanns", "herrmanns": "herrmanns",
  "dentalife": "dentalife",
  "friskies": "friskies",
  // Premium / super-premium
  "acana": "acana",
  "orijen": "orijen",
  "farmina": "farmina", "n&d": "farmina", "n & d": "farmina",
  "ziwi peak": "ziwi", "ziwipeak": "ziwi", "ziwi": "ziwi",
  "animonda": "animonda", "grancarno": "animonda",
  "wolfsblut": "wolfsblut", "wolf's blut": "wolfsblut", "wolfs blut": "wolfsblut",
  "terra canis": "terra-canis", "terracanis": "terra-canis",
  "mjamjam": "mjamjam", "mjam mjam": "mjamjam",
  "inaba": "inaba",
  "rinti": "rinti",
  "happy dog": "happy-dog", "happydog": "happy-dog",
  "taste of the wild": "taste-of-the-wild",
  "canagan": "canagan",
  "brit care": "brit", "brit premium": "brit", "brit": "brit",
  "carnilove": "carnilove",
  "belcando": "belcando",
  "grau": "grau",
  "rocco": "rocco",
  "smilla": "smilla",
  "lukullus": "lukullus",
  "christopherus": "christopherus",
  "yarrah": "yarrah",
  "trovet": "trovet",
  "julius-k9": "julius-k9", "julius k9": "julius-k9", "juliusk9": "julius-k9",
  "purizon": "purizon",
  "lily's kitchen": "lilys-kitchen", "lilys kitchen": "lilys-kitchen",
  "barking heads": "barking-heads",
  "markus mühle": "markus-muhle", "markus muhle": "markus-muhle",
  "schesir": "schesir",
  "defu": "defu",
  "wahre liebe": "wahre-liebe",
  "james wellbeloved": "james-wellbeloved",
  "harringtons": "harringtons",
  "forthglade": "forthglade",
  "applaws": "applaws",
  "naturo": "naturo",
  "wainwright's": "wainwrights", "wainwrights": "wainwrights",
  "carna4": "carna4",
  "nutrivet": "nutrivet",
  "dukes farm": "dukes-farm", "dukesfarm": "dukes-farm",
  "concept for life": "concept-for-life",
  "bewital": "bewital",
  // DierenwinkelXL (slugs gelijk aan die van Huisdierenbazaar waar het merk daar al staat)
  "natural health": "natural-health", "stuzzy": "stuzzy", "bravoer": "bravoer",
  "bikkel": "bikkel", "smoothiedog": "smoothiedog", "canumi": "canumi",
  "bf petfood": "bf-petfood", "bf -": "bf-petfood",
  "tribal": "tribal", "symply": "symply", "greenfield 21": "greenfield-21", "yora": "yora",
  "daily meat": "daily-meat", "energique": "energique", "mcadams": "mcadams", "darf": "darf",
  "vitalstyle": "vitalstyle", "vital style": "vitalstyle", "rokus": "rokus",
  // Petgamma en Plein.nl
  "euro-premium": "euro-premium", "voskes": "voskes", "holland diervoeders": "holland-diervoeders", "woef woef": "woef-woef",
  "smoofl": "smoofl", "rosewood": "rosewood", "beeztees": "beeztees", "garvo": "garvo", "vigor & sage": "vigor-sage",
  "vigor and sage": "vigor-sage", "ydolo": "ydolo", "jack doggies": "jack-doggies", "rodi": "rodi", "gimdog": "gimdog",
  "barfmenu": "barfmenu", "top winner": "top-winner", "pawr": "pawr", "kasper faunafood": "kasper-faunafood",
  // Medpets (slugs gelijk aan die van Huisdierenbazaar waar het merk daar al staat). Specific: zie MERK_VOORAAN
  "sanimed": "sanimed", "veterinary hpm": "virbac", "vetality": "vetality", "riverwood": "riverwood", "riverwood butcher": "riverwood", "fish4dogs": "fish4dogs",
  "wow": "wow", "dr. clauder": "dr-clauders", "dr clauder": "dr-clauders", "montego karoo": "montego", "it's my dog": "its-my-dog",
};

// Nette weergavenaam per slug
const MERK_NAMEN = {
  "royal-canin": "Royal Canin", "hills": "Hill's", "purina": "Purina Pro Plan", "purina-one": "Purina ONE",
  "purina-beneful": "Purina Beneful", "purina-dog-chow": "Purina Dog Chow", "eukanuba": "Eukanuba",
  "pedigree": "Pedigree", "iams": "Iams", "josera": "Josera", "frolic": "Frolic", "edgard-cooper": "Edgard & Cooper",
  "bella-duke": "Bella & Duke", "bonzo": "Bonzo", "perfect-fit": "Perfect Fit", "chappi": "Chappi",
  "vitakraft": "Vitakraft", "cesar": "Cesar", "butchers": "Butcher's", "winalot": "Winalot", "goodboy": "Goodboy",
  "meatyway": "MeatyWay", "prins": "Prins", "renske": "Renske", "cavom": "Cavom", "farm-food": "Farm Food",
  "carnibest": "Carnibest", "kivo": "Kivo", "smolke": "Smølke", "hobbydog": "Hobbydog", "arden-grange": "Arden Grange",
  "natural-greatness": "Natural Greatness", "profine": "Profine", "essential-foods": "Essential Foods",
  "alpha-spirit": "Alpha Spirit", "wooof": "WOOOF", "just-russel": "Just Russel", "acana": "Acana", "orijen": "Orijen", "farmina": "Farmina N&D",
  "ziwi": "ZIWI Peak", "animonda": "Animonda", "wolfsblut": "Wolfsblut", "terra-canis": "Terra Canis",
  "mjamjam": "MjAMjAM", "inaba": "Inaba", "rinti": "Rinti", "happy-dog": "Happy Dog",
  "taste-of-the-wild": "Taste of the Wild", "canagan": "Canagan", "brit": "Brit", "carnilove": "Carnilove",
  "belcando": "Belcando", "grau": "GRAU", "rocco": "Rocco", "smilla": "Smilla", "lukullus": "Lukullus",
  "christopherus": "Christopherus", "yarrah": "Yarrah", "trovet": "Trovet", "julius-k9": "Julius-K9",
  "purizon": "Purizon", "lilys-kitchen": "Lily's Kitchen", "barking-heads": "Barking Heads",
  "markus-muhle": "Markus-Mühle", "schesir": "Schesir", "defu": "Defu", "wahre-liebe": "Wahre Liebe",
  "james-wellbeloved": "James Wellbeloved", "harringtons": "Harringtons", "forthglade": "Forthglade",
  "applaws": "Applaws", "naturo": "Naturo", "wainwrights": "Wainwright's", "carna4": "Carna4",
  "nutrivet": "Nutrivet", "dukes-farm": "Dukes Farm", "concept-for-life": "Concept for Life", "bewital": "Bewital",
  "brekz": "Brekz", "wolf-of-wilderness": "Wolf of Wilderness", "briantos": "Briantos", "natural-trainer": "Natural Trainer",
  "trixie": "Trixie", "8in1": "8in1", "bosch": "Bosch", "biofood": "Biofood", "boxby": "Boxby", "dokas": "Dokas",
  "natures-variety": "Nature's Variety", "macs": "MAC's", "granatapet": "Granatapet", "dibo": "DIBO", "hardys": "Hardys",
  "lucky-jim": "Lucky Jim", "advance": "Advance", "ultima": "Ultima", "virbac": "Virbac", "euro-premium": "Euro Premium",
  "fokker": "Fokker", "carocroc": "CaroCroc", "rosies-farm": "Rosie's Farm", "fleischeslust": "Fleischeslust",
  "dolina-noteci": "Dolina Noteci", "forza10": "Forza10", "seberus": "Seberus", "tiaki": "Tiaki", "opti-life": "Opti Life",
  "bozita": "Bozita", "canex": "Canex", "chewies": "Chewies", "lukos": "Lukos", "braaaf": "Braaaf", "calibra": "Calibra",
  "wiejska-zagroda": "Wiejska Zagroda", "arquivet": "Arquivet", "fitmin": "Fitmin", "greenwoods": "Greenwoods",
  "whimzees": "Whimzees", "green-petfood": "Green Petfood", "dogs-love": "Dog's Love", "garden-bites": "Garden Bites",
  "almo-nature": "Almo Nature", "burns": "Burns", "josidog": "JosiDog", "denkadog": "Denkadog", "luposan": "Luposan",
  "larsson-farm": "Larsson Farm", "arion": "Arion", "soopa": "Soopa", "monge": "Monge", "wellness-core": "Wellness Core",
  "prolife": "Prolife", "pan-miesko": "Pan Mięsko", "smartbones": "SmartBones", "simpsons": "Simpsons Premium",
  "herrmanns": "Herrmann's", "dentalife": "Purina Dentalife", "friskies": "Friskies",
  "natural-health": "Natural Health", "stuzzy": "Stuzzy", "bravoer": "Bravoer", "bikkel": "Bikkel",
  "smoothiedog": "Smoothiedog", "canumi": "Canumi", "bf-petfood": "BF Petfood", "tribal": "Tribal", "symply": "Symply",
  "greenfield-21": "Greenfield 21", "yora": "Yora", "daily-meat": "Daily Meat", "energique": "Energique",
  "mcadams": "McAdams", "darf": "Darf", "vitalstyle": "VitalStyle", "rokus": "Rokus",
  "voskes": "Voskes", "holland-diervoeders": "Holland Diervoeders", "woef-woef": "Woef Woef", "smoofl": "Smoofl",
  "rosewood": "Rosewood", "beeztees": "Beeztees", "garvo": "Garvo", "vigor-sage": "Vigor & Sage", "ydolo": "YDOLO",
  "jack-doggies": "Jack Doggies", "rodi": "Rodi", "gimdog": "GimDog", "barfmenu": "BARFmenu", "top-winner": "Top Winner",
  "pawr": "PAWR", "kasper-faunafood": "Kasper Faunafood",
  "sanimed": "Sanimed", "vetality": "Vetality", "riverwood": "Riverwood", "fish4dogs": "Fish4Dogs", "wow": "WOW!",
  "dr-clauders": "Dr. Clauder's", "montego": "Montego", "its-my-dog": "It's My Dog", "specific": "Specific",
};

// Volgorde op de voorpagina: best verkochte / meest gevoerde merken in Nederland eerst.
const POPULARITEIT = [
  "royal-canin", "pedigree", "hills", "purina", "bonzo", "prins", "eukanuba", "renske", "cavom", "just-russel", "farm-food",
  "edgard-cooper", "josera", "acana", "orijen", "happy-dog", "iams", "carnibest", "kivo", "frolic", "cesar",
  "purina-beneful", "purina-one", "farmina", "brit", "yarrah", "trovet",
];

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MERK_REGEX = Object.entries(MERK_MAP)
  .sort((a, b) => b[0].length - a[0].length) // langste sleutel eerst ("purina one" voor "purina")
  .map(([key, slug]) => ({ slug, re: new RegExp(`(^|[^a-z0-9ø])${escRe(key)}($|[^a-z0-9ø])`) }));

// Merken met een gewoon woord als naam tellen alleen vooraan de naam: "Specific Adult CXW" wel,
// "Eukanuba Breed Specific Boxer" niet
const MERK_VOORAAN = [[/^\s*specific\s/i, "specific"]];
const merkVooraan = t => (MERK_VOORAAN.find(([re]) => re.test(`${t || ""} `)) || [])[1] || null;

function zoekMerk(tekst) {
  // ’ ´ ` → ' zodat "Nature’s Variety" en "Dog´s Love" ook matchen
  const t = (tekst || "").toLowerCase().replace(/[’´`‘]/g, "'").replace(/[®™©]/g, " "); // ook "BF®Petfood"
  if (!t) return null;
  for (const { slug, re } of MERK_REGEX) if (re.test(t)) return slug;
  return null;
}

function detectMerk(naam, merkVeld = "") {
  const slug = zoekMerk(merkVeld) || zoekMerk(naam) || merkVooraan(merkVeld) || merkVooraan(naam);
  return slug ? { slug, naam: MERK_NAMEN[slug] || merkVeld } : { slug: "overig", naam: merkVeld || "" };
}

// ── INDELING ──

// Soort voer. Eerst woorden die zeker een snack zijn, dan natvoer, dan droogvoer. Twijfelwoorden (dental, bot,
// bone, stick) maken er alleen een snack van als het niet duidelijk hoofdvoer is: "Royal Canin Dental Hond 13 kg"
// en "Hill's Prescription Diet t/d" zijn droogvoer, "Dental Sticks 28 stuks" is een snack.
const SNACK_ZEKER = ["snack", "treat", "traktatie", "kauw", "koekje", "kluif", "beloning", "salami", "jerky", "wrap",
  "tandenborstel", "dentastix", "dentalife", "smoothie", "topping", "bonbon", "stick", "rawhide", "runderhuid", "chew",
  "munchie", "hondenbot", "botje", "botten", "jumbone"];
const NATVOER_WOORDEN = ["natvoer", "blik", "pouch", "sachet", "kuip", "mousse", "pate", "paté", "jelly", "loaf", "schaaltje",
  "in saus", "in gelei", "wetfood"];
const NATVOER_RE = /\b(?:wet|nat|alu)\b/;
const DROOG_WOORDEN = ["droogvoer", "brok", "kibble", "croquette"];
const DROOG_RE = /\b(?:dry|zak|bag|droog)\b/;
const TWIJFEL_SNACK = /\b(?:dental|bot|botten|bone|bones|stick|sticks)\b/;
const HOOFDVOER = /hondenvoer|\bvoer\b|\bdiet\b|veterinary|prescription|droogvoer|brokken/;

const FASE_MAP = [
  { fase: "puppy",  keywords: ["puppy", "pup", "junior", "young"] },
  { fase: "senior", keywords: ["senior", "mature", "ageing", "aging", "7+", "8+", "9+", "10+", "11+"] },
  { fase: "adult",  keywords: ["adult", "volwassen"] },
];

function detectBijzonder(naam) {
  const lower = naam.toLowerCase();
  return {
    graanvrij: ["graanvrij", "grain free", "grain-free", "grainless"].some(k => lower.includes(k)),
    biologisch: ["biologisch", "organic", "bio ", "bio-"].some(k => lower.includes(k)),
  };
}

function detectTextuur(naam) {
  const lower = naam.toLowerCase();
  if (SNACK_ZEKER.some(k => lower.includes(k))) return "snacks";
  if (NATVOER_WOORDEN.some(k => lower.includes(k)) || NATVOER_RE.test(lower)) return "natvoer";
  if (DROOG_WOORDEN.some(k => lower.includes(k)) || DROOG_RE.test(lower)) return "droogvoer";
  if (TWIJFEL_SNACK.test(lower)) {
    // Eén zak van 1,5 kg of meer met "dental" in de naam is hoofdvoer (Royal Canin Dental Hond 13 kg)
    const { sig } = verpakking(naam);
    const m = (sig || "").match(/^1x(\d+)$/);
    const groteZak = /\bdental\b/.test(lower) && m && +m[1] >= 1500;
    return HOOFDVOER.test(lower) || groteZak ? "droogvoer" : "snacks";
  }
  // Hondenvoer in een pak van minstens 6 stuks van 300 tot 850 gram zonder ander kenmerk: blikken
  // ("Taste of the Wild - Wetlands Canine Hondenvoer - 12 x 390 g")
  const { sig } = verpakking(naam);
  const m = (sig || "").match(/^(\d+)x(\d+)$/);
  if (m && +m[1] >= 6 && +m[2] >= 300 && +m[2] <= 850 && /hondenvoer/.test(lower)) return "natvoer";
  return "droogvoer";
}

// Geen voer of snack: accessoires, verzorging en supplementen. Die horen niet in een prijsvergelijking van
// hondenvoer. Voorbeelden uit de feeds: TIAKI interactieve traktatie dispenser, Beeztees voerautomaat,
// Trixie tandpasta, zalmolie, Fortiflora, Brit Vitamins, Royal Canin Supplement.
const ACCESSOIRE = /dispenser|voerbak|drinkbak|drinkfles|drinkfontein|voerautomaat|voerton\b|waterreservoir|\bfles met\b|anti-snackbak|lickball|tandpasta|snackzak|hip bag|heuptas|treat bag|dog activity|memory trainer/;
const SUPPLEMENT = /supplement|fortiflora|\bprobiotic\b|\bvitamins\b|\btabletten\b|\bcapsules?\b|megaderm/;
// Zalmolie, schapenvet en groenlipmossel zitten ook in gewoon voer ("Farm Food HE met Schotse zalmolie hondenvoer
// 12 kg"). Alleen de olie, het vloeibare vet en het poeder zelf vallen af.
const OLIE_OF_POEDER = /(?:zalmolie|schapenvet|groenlipmossel)/;
const ALS_OLIE_OF_POEDER = /\d\s*(?:ml|l|ltr|liter)\b|poeder|vloeibaar/;
function isGeenVoer(naam) {
  const lower = naam.toLowerCase();
  // Voer met een cadeautje erbij ("12 kg ... + voerbak") blijft voer
  if (/\+/.test(lower) && /\d\s*kg\b/.test(lower) && HOOFDVOER.test(lower)) return false;
  if (ACCESSOIRE.test(lower)) return true;
  if (OLIE_OF_POEDER.test(lower) && ALS_OLIE_OF_POEDER.test(lower)) return true;
  return SUPPLEMENT.test(lower) && !/snack|kauw/.test(lower);
}

function detectFase(naam) {
  const lower = naam.toLowerCase();
  for (const { fase, keywords } of FASE_MAP) if (keywords.some(k => lower.includes(k))) return fase;
  return "adult";
}

// Categoriepad dat met een ander dier begint ("Knaagdier|Droogvoer & zaden", "vogels-voeding"): geen hondenvoer,
// ook al staat er "droogvoer" in. Petgamma en DierenwinkelXL verkopen voer voor alle dieren.
const ANDER_DIER = /^(knaagdier|vogel|kat\b|katten|kat-|vis\b|vissen|aquarium|vijver|terrarium|reptiel|boerderij|paard|pluimvee|duif|duiven|konijn|cavia|tuin-en-erfdieren)/;

function isHondenvoer(naam, categorie = "") {
  const eersteCategorie = (categorie || "").split(/[|>\/]/)[0].trim().toLowerCase();
  if (ANDER_DIER.test(eersteCategorie)) return false;
  const tekst = (naam + " " + categorie).toLowerCase().replace(/['"„"«»]/g, " ");
  if (VOER_UITSLUIT.some(k => tekst.includes(k))) return false;
  if (VOER_DIRECT.some(k => tekst.includes(k))) return true;
  const heeftHond = /\bhond(en)?\b/.test(tekst) || /\bdogs?\b/.test(tekst) || /\bhunde?\b/.test(tekst) ||
                    tekst.includes("puppy") || tekst.includes("chien") || /\bcane\b/.test(tekst);
  if (!heeftHond) return false;
  return VOER_INGREDIENTEN.some(r => r.test(tekst));
}

function isKattenproduct(naam, categorie = "") {
  const tekst = (naam + " " + categorie).toLowerCase();
  return (
    /\bkat(ten)?\b/.test(tekst) || /\bkatten\w*/.test(tekst) || /\bcat\b/.test(tekst) || /\bfeline\b/.test(tekst) ||
    /\bkitten\b/.test(tekst) || tekst.includes("pour chat") || tekst.includes("per gatto") ||
    /\bkonijn(en)?\b/.test(tekst) || /\bhamster\b/.test(tekst) || /\bvogel(voer|zaad)\b/.test(tekst) ||
    /\bbird food\b/.test(tekst) || /\baquar/.test(tekst)
  );
}

// Feeds zonder categorie (Medpets): de naam noemt het dier vaak niet ("Royal Canin Indoor 27 - 2 kg" is
// kattenvoer, "Acana Pacifica Dog Regionals - 6 kg" hondenvoer). De winkellink eindigt wel vaak op het dier
// ("...-kattenvoer?sku=MP19107") en anders noemt de omschrijving het.
const LINK_HOND = /hond|puppy|\bdog\b|canine/;
const LINK_KAT = /\bkat|kitten|feline|\bcat\b|babycat|poes/;
const TEKST_HOND = /\b(?:hond\w*|pup|puppy\w*|puppies|reu|reuen|teef|canine)\b/gi;
const TEKST_KAT = /\b(?:kat|katten\w*|katje\w*|kitten\w*|poes\w*|poezen|feline)\b/gi;

function dierUitTekst(link, omschrijving) {
  const slug = (link || "").split("?")[0].split("/").pop().toLowerCase();
  const h = LINK_HOND.test(slug), k = LINK_KAT.test(slug);
  if (h !== k) return h ? "hond" : "kat";
  const t = omschrijving || "";
  const nh = (t.match(TEKST_HOND) || []).length, nk = (t.match(TEKST_KAT) || []).length;
  if (nh && !nk) return "hond";
  if (nk && !nh) return "kat";
  return null;
}

// Hondenvoer volgens de omschrijving: een verpakking met een echt gewicht (geen hondgewicht als "20-40 kg",
// geen stuks) en een omschrijving over voer. Medicijnen, verzorging en accessoires vallen af op de naam.
const TEKST_VOER = /voer|voeding|brok|snack|kauw|beloning|maaltijd|dieet|paté|\bpate\b|\bblik/i;
const GEEN_VOER = /tablet|capsule|supplement|poeder|olie\b|spray|pasta|\bgel\b|druppel|zalf|cr[eè]me|melk|voerbak|drinkbak|flossy|knopen|\btouw|\d\s*(?:ml|l|ltr|liter)\b/i;

function isVoerVolgensTekst(naam, omschrijving) {
  const lower = naam.toLowerCase();
  if (VOER_UITSLUIT.some(k => lower.includes(k)) || GEEN_VOER.test(lower)) return false;
  const { sig } = verpakking(naam);
  if (!sig || /st$|\?/.test(sig)) return false;
  return TEKST_VOER.test(omschrijving || "");
}

// ── PRIJZEN ──

function parsePrijs(v) {
  if (!v) return NaN;
  const s = String(v).replace(/[^\d.,-]/g, "");       // "EUR26.99" → "26.99"
  if (!s) return NaN;
  // "1.234,56" → 1234.56 ; "12,99" → 12.99 ; "12.99" → 12.99
  const norm = s.includes(",") && s.lastIndexOf(",") > s.lastIndexOf(".")
    ? s.replace(/\./g, "").replace(",", ".")
    : s.replace(/,/g, "");
  return parseFloat(norm);
}

function kortingPct(oud, nieuw) {
  if (!oud || !nieuw || oud <= nieuw) return 0;
  return Math.round(((oud - nieuw) / oud) * 100);
}

// ── DEAL BOUWEN ──

// TradeTracker "direct linking" loopt via een pagina op het domein van de winkel:
//   https://www.brekz.nl/dieren/?tt=9620_1161548_511916_&r=<productpagina>
// Brekz heeft die pagina weggehaald (404, december 2026), dus alle Brekz-links waren dood. De gewone
// TradeTracker-kliklink registreert de klik op dezelfde manier en stuurt door naar de productpagina:
//   https://tc.tradetracker.net/?c=9620&m=1161548&a=511916&r=&u=<productpagina>
function tradeTrackerLink(url) {
  let u;
  try { u = new URL(url); } catch { return url; }
  const tt = (u.searchParams.get("tt") || "").match(/^(\d+)_(\d+)_(\d+)_(.*)$/);
  const doel = u.searchParams.get("r");
  if (!tt || !doel || !/^https?:\/\//.test(doel)) return url;
  const [, campagne, materiaal, site, referentie] = tt;
  return `https://tc.tradetracker.net/?c=${campagne}&m=${materiaal}&a=${site}&r=${encodeURIComponent(referentie)}&u=${encodeURIComponent(doel)}`;
}

// Dubbel gecodeerde tekens herstellen: "MonoproteÃ¯ne" → "Monoproteïne" (UTF-8 die als Latin-1 is gelezen)
function herstelTekens(s) {
  if (!s || !/[ÃÂ][\u0080-\u00BF]/.test(s)) return s;
  const hersteld = Buffer.from(s, "latin1").toString("utf8");
  return hersteld.includes("\uFFFD") ? s : hersteld;
}

function bouwDeal(feed, i, v, stats) {
  const { merkVeld, prijsStr, rrpStr, afbeelding, url, categorie, verzendStr, ean } = v;
  const naam = herstelTekens(v.naam);
  if (!naam || !url) return null;
  if (PROEF.test(naam)) return null;
  const prijs = parsePrijs(prijsStr);
  if (isNaN(prijs) || prijs <= 0) return null;
  if (isGratisProefje(naam, prijs)) return null;
  if (isKattenproduct(naam, categorie)) return null;
  if (feed.dierUitTekst && !categorie) {
    const dier = dierUitTekst(v.winkelLink, v.omschrijving);
    const naamZegtHond = /\bhond(en)?\b|\bdogs?\b|puppy/i.test(naam);
    if (dier === "kat" && !naamZegtHond) return null;
    // "canin" (voor "Canine") staat in VOER_DIRECT, maar zit ook in de merknaam "Royal Canin", die ook kattenvoer
    // maakt ("Royal Canin FHN Sensory Taste In Gravy"). Is het dier niet bekend, dan telt de merknaam niet mee.
    const naamVoorFilter = dier === "hond" ? naam : naam.replace(/royal\s+canin\b/gi, "Royal");
    if (!isHondenvoer(naamVoorFilter) && !(dier === "hond" && isVoerVolgensTekst(naam, v.omschrijving))) return null;
  } else if (!isHondenvoer(naam, categorie)) return null;
  if (isGeenVoer(naam)) { if (stats) stats.geenVoer = (stats.geenVoer || 0) + 1; return null; }
  let merk = detectMerk(naam, merkVeld);
  // Bij feeds met een betrouwbaar merkveld (zoals Huisdierenbazaar) ook onbekende merken tonen
  if (merk.slug === "overig" && feed.merkenUitFeed && merkVeld) {
    const slug = merkVeld.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o")
      .replace(/&/g, "en").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (slug) merk = { slug, naam: merkVeld };
  }
  if (merk.slug === "overig") {
    // Onbekende merken bijhouden, zodat je ziet welke merken je nog mist
    if (stats) {
      const key = (merkVeld || naam.split(/\s+/).slice(0, 2).join(" ")).trim();
      stats.onbekend[key] = (stats.onbekend[key] || 0) + 1;
    }
    return null;
  }
  const rrp = parsePrijs(rrpStr);
  const pct = kortingPct(rrp, prijs);
  if (pct < (feed.minKorting || 0)) return null;
  const verzend = parsePrijs(verzendStr);
  const bijzonder = detectBijzonder(naam);
  return {
    id: `${feed.winkel}-${i}`,
    winkel: feed.winkel, winkelnaam: feed.naam, naam,
    merk: merk.slug, merkNaam: merk.naam,
    textuur: detectTextuur(naam),
    fase: detectFase(naam),
    graanvrij: bijzonder.graanvrij,
    biologisch: bijzonder.biologisch,
    prijs: prijs.toFixed(2),
    prijsOud: pct > 0 ? rrp.toFixed(2) : null,
    korting: pct,
    besparing: pct > 0 ? (rrp - prijs).toFixed(2) : null,
    afbeelding: afbeelding || "", url: tradeTrackerLink(url),
    gratis_verzending: !isNaN(verzend) && verzend === 0,
    ean: ean || "", // alleen voor productkoppeling tijdens de build
    ...(feed.alleenEan ? { alleenEan: true } : {}),
  };
}

// ── CSV (Awin, TradeTracker, Daisycon CSV) ──

// HTML-entiteiten zoals &apos; bevatten een ';' en breken puntkomma-feeds. Vóór het splitsen ombuigen.
function ontsmetRuweTekst(text) {
  return text
    .replace(/&apos;|&#0?39;|&#x27;/gi, "'")
    .replace(/&quot;|&#0?34;/gi, "\u0001")        // tijdelijk, wordt per veld een "
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function kiesScheidingsteken(kop) {
  const kandidaten = ["|", ";", "\t", ","];
  let beste = ",", max = -1;
  for (const c of kandidaten) {
    const n = kop.split(c).length - 1;
    if (n > max) { max = n; beste = c; }
  }
  return beste;
}

// Quote-bewuste CSV-parser (RFC 4180): velden tussen "..." mogen scheidingstekens en "" bevatten.
function* csvRijen(text, sep) {
  let i = 0;
  const n = text.length;
  while (i < n) {
    const row = [];
    let veld = "";
    let klaar = false;
    while (!klaar) {
      if (text[i] === '"') {
        // veld tussen aanhalingstekens
        i++;
        let start = i;
        veld = "";
        while (i < n) {
          const j = text.indexOf('"', i);
          if (j === -1) { veld += text.slice(start); i = n; break; }
          if (text[j + 1] === '"') { veld += text.slice(start, j + 1); i = j + 2; start = i; continue; }
          veld += text.slice(start, j); i = j + 1; break;
        }
        // rest tot scheidingsteken / regeleinde
        while (i < n && text[i] !== sep && text[i] !== "\n" && text[i] !== "\r") veld += text[i++];
      } else {
        let j = i;
        while (j < n && text[j] !== sep && text[j] !== "\n" && text[j] !== "\r") j++;
        veld = text.slice(i, j);
        i = j;
      }
      row.push(veld.replace(/\u0001/g, '"').trim());
      if (i >= n) { klaar = true; }
      else if (text[i] === sep) { i++; }
      else { // regeleinde
        if (text[i] === "\r" && text[i + 1] === "\n") i += 2; else i++;
        klaar = true;
      }
    }
    if (row.length > 1 || row[0]) yield row;
  }
}

// Kolomnamen per netwerk, eerste die bestaat wint
const KOLOMMEN = {
  naam:      ["product_name", "name", "title", "productname"],
  merk:      ["brand_name", "brand", "merk"],
  prijs:     ["search_price", "price", "sale_price", "prijs"],
  rrp:       ["rrp_price", "rrp", "was_price", "fromprice", "price_old", "priceold", "original_price", "list_price", "store_price",
              "product_price_old"],   // Awin (Medpets)
  afbeelding:["merchant_image_url", "aw_image_url", "imageurl_large", "imageurl", "image_url", "image_link", "image",
              "image_large", "image_default", "image_medium"],   // laatste drie: Daisycon
  url:       ["aw_deep_link", "producturl", "deeplink", "link", "url", "merchant_deep_link"],
  categorie: ["category_name", "merchant_category", "merchant_product_category_path", "categorypath", "category_path", "categories", "category"],
  verzend:   ["delivery_cost", "deliverycosts", "shipping_cost", "shipping", "price_shipping"],
  ean:       ["ean", "gtin", "ean13", "product_gtin", "upc"],
  // Alleen voor feeds met dierUitTekst (geen categorie)
  omschrijving: ["description", "product_description", "omschrijving"],
  winkelLink:   ["merchant_deep_link"],
};

function parseCSV(text, feed, debugInfo, stats) {
  text = ontsmetRuweTekst(text);
  const eersteRegelEinde = text.indexOf("\n");
  const sep = kiesScheidingsteken(text.slice(0, eersteRegelEinde === -1 ? undefined : eersteRegelEinde));
  const rijen = csvRijen(text, sep);
  const kop = rijen.next().value || [];
  const headers = kop.map(h => h.toLowerCase().replace(/^﻿/, ""));
  const idx = {};
  for (const [veld, namen] of Object.entries(KOLOMMEN)) {
    idx[veld] = namen.map(nm => headers.indexOf(nm)).filter(x => x >= 0);
  }
  if (debugInfo) { debugInfo.scheidingsteken = sep; debugInfo.kolommen = headers.join(", "); }

  const deals = [];
  let i = 0, regels = 0;
  for (const row of rijen) {
    regels++;
    // eerste niet-lege kolom uit de kandidaten (bijv. merchant_image_url leeg → aw_image_url)
    const get = veld => { for (const k of idx[veld]) if (row[k]) return row[k]; return ""; };
    const d = bouwDeal(feed, i++, {
      naam: get("naam"), merkVeld: get("merk"), prijsStr: get("prijs"), rrpStr: get("rrp"),
      afbeelding: get("afbeelding"), url: get("url"), categorie: get("categorie"), verzendStr: get("verzend"), ean: get("ean"),
      ...(feed.dierUitTekst ? { omschrijving: get("omschrijving"), winkelLink: get("winkelLink") } : {}),
    }, stats);
    if (d) deals.push(d);
  }
  if (debugInfo) debugInfo.aantalRegels = regels;
  return deals;
}

// ── XML (Daisycon / TradeTracker XML) ──

function parseXML(xml, feed, debugInfo, stats) {
  // Daisycon zet elk product in <product_info>, andere netwerken in <product> of <item>
  const items = xml.match(/<product\b[^>]*>([\s\S]*?)<\/product>/g) || xml.match(/<product_info\b[^>]*>([\s\S]*?)<\/product_info>/g)
    || xml.match(/<item\b[^>]*>([\s\S]*?)<\/item>/g) || [];
  if (debugInfo) debugInfo.aantalRegels = items.length;
  const ontsmet = s => s.replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const patronen = new Map();
  // Precies deze tag: <image> mag niet <images> vangen en <price> niet <price_old>
  const patroon = tag => patronen.get(tag) || patronen.set(tag,
    new RegExp(`<${tag}(?:\\s[^>]*)?><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}(?:\\s[^>]*)?>([^<]*)<\\/${tag}>`, "i")).get(tag);
  return items.map((item, i) => {
    const get = (...tags) => {
      for (const tag of tags) {
        const m = item.match(patroon(tag));
        if (m && (m[1] || m[2])) return ontsmet((m[1] || m[2]).trim());
      }
      return "";
    };
    return bouwDeal(feed, i, {
      naam: get("title", "name", "product_name"),
      merkVeld: get("brand", "brand_name"),
      prijsStr: get("price", "sale_price", "search_price"),
      rrpStr: get("price_old", "originalPrice", "oldPrice", "listPrice", "priceold", "fromprice", "rrp"),
      // Daisycon: <images><image><location>…</location></image></images>
      afbeelding: get("image_large", "imageUrl", "image_url", "image", "image_default", "location"),
      url: get("link", "productUrl", "url", "deeplink", "deepLink"),
      categorie: get("category_path", "category", "categoryName"),
      verzendStr: get("delivery_costs", "shipping_cost", "deliveryCosts", "price_shipping"),
      ean: get("ean", "gtin", "ean13"),
    }, stats);
  }).filter(Boolean);
}

// ── OPHALEN ──

async function decompress(res, feedUrl) {
  const buf = Buffer.from(await res.arrayBuffer());
  const isGzip = buf[0] === 0x1f && buf[1] === 0x8b; // gzip magic bytes, betrouwbaarder dan headers
  if (isGzip) {
    try { return (await gunzip(buf)).toString("utf-8"); }
    catch (e) { console.error(`Gunzip mislukt voor ${feedUrl.slice(0, 40)}:`, e.message); }
  }
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) { // zip ("PK\x03\x04"): Awin met compression/zip
    try { return (await pakZipUit(buf)).toString("utf-8"); }
    catch (e) { console.error(`Unzip mislukt voor ${feedUrl.slice(0, 40)}:`, e.message); }
  }
  return buf.toString("utf-8");
}

// Eerste bestand uit een zip. De grootte staat betrouwbaar in de centrale map aan het eind van het bestand
// (in de lokale kop kan die 0 zijn als de zip gestreamd is gemaakt).
async function pakZipUit(buf) {
  let eind = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eind = i; break; }
  }
  if (eind < 0) throw new Error("einde van de zip niet gevonden");
  const map = buf.readUInt32LE(eind + 16);
  if (buf.readUInt32LE(map) !== 0x02014b50) throw new Error("centrale map van de zip niet gevonden");
  const methode = buf.readUInt16LE(map + 10);
  const grootte = buf.readUInt32LE(map + 20);
  const kop = buf.readUInt32LE(map + 42);
  const start = kop + 30 + buf.readUInt16LE(kop + 26) + buf.readUInt16LE(kop + 28);
  const data = buf.subarray(start, start + grootte);
  if (methode === 0) return data;
  if (methode === 8) return inflateRaw(data);
  throw new Error(`zip-methode ${methode} wordt niet ondersteund`);
}

// Crawlbestand (extern/<winkel>.json). Elke prijs krijgt het tijdstip waarop de crawler die productpagina
// voor het laatst heeft gelezen (gecontroleerd): de crawler doet niet alle pagina's op één dag.
function leesBestandFeed(feed, debugInfo, stats) {
  const data = JSON.parse(require("fs").readFileSync(feed.bestand, "utf8"));
  // Uitverkochte producten tellen niet mee (de crawler leest de voorraad op de productpagina).
  const lijst = Object.entries(data.producten || {}).filter(([, p]) => !p.geenVoer && !p.uitverkocht);
  if (debugInfo) { debugInfo.aantalRegels = lijst.length; debugInfo.bestandBijgewerkt = data.bijgewerkt; }
  return lijst.map(([url, p], i) => {
    const d = bouwDeal(feed, i, {
      naam: p.naam, merkVeld: p.merk, prijsStr: p.prijs, rrpStr: p.prijsOud || "",
      afbeelding: p.afbeelding, url: feed.utm ? `${url}${url.includes("?") ? "&" : "?"}${feed.utm}` : url,
      categorie: p.categorie || "hondenvoer", verzendStr: "", ean: p.ean || "",
    }, stats);
    if (d) d.bijgewerkt = p.gecontroleerd || data.bijgewerkt || null;
    return d;
  }).filter(Boolean);
}

async function fetchFeed(feed, debugInfo, stats, timeoutMs = 120000) {
  if (!feed.url) return [];
  if (feed.bestand) {
    try { return leesBestandFeed(feed, debugInfo, stats); }
    catch (err) { if (debugInfo) debugInfo.fout = err.message; return []; }
  }
  try {
    const res = await fetch(feed.url, {
      headers: { "User-Agent": "HondenvoerDeal/2.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (debugInfo) debugInfo.status = res.status;
    if (!res.ok) return [];
    const text = await decompress(res, feed.url);
    if (debugInfo) { debugInfo.bytes = text.length; debugInfo.eersteRegel = text.split("\n")[0].substring(0, 120); }
    // Formaat uit de inhoud, niet uit de instelling: Daisycon levert dezelfde winkel als CSV of als XML
    const isXml = /^\s*</.test(text.replace(/^\uFEFF/, "").slice(0, 100));
    return isXml ? parseXML(text, feed, debugInfo, stats) : parseCSV(text, feed, debugInfo, stats);
  } catch (err) {
    console.error(`Feed fout ${feed.naam}:`, err.message);
    if (debugInfo) debugInfo.fout = err.message;
    return [];
  }
}

async function haalAlleDeals({ debug = false, timeoutMs } = {}) {
  const stats = { onbekend: {} };
  const debugInfo = [];
  const resultaten = await Promise.all(FEEDS.map(async feed => {
    const info = { slug: feed.winkel, winkel: feed.naam, url: feed.bestand ? (feed.url ? "bestand" : "ontbreekt") : feed.url ? "ingesteld" : "ontbreekt" };
    const t0 = Date.now();
    const deals = await fetchFeed(feed, info, stats, timeoutMs);
    info.deals = deals.length;
    info.seconden = +((Date.now() - t0) / 1000).toFixed(1);
    // Geslaagd: de feed is opgehaald en gelezen en levert aanbiedingen. Alleen dan krijgt de winkel een nieuwe
    // datum (tijd). Bij een crawlbestand is dat het moment van de laatste crawl.
    info.geslaagd = !!feed.url && !info.fout && deals.length > 0 && (feed.bestand ? true : info.status === 200);
    if (info.geslaagd) info.tijd = feed.bestand ? (info.bestandBijgewerkt || null) : new Date().toISOString();
    debugInfo.push(info);
    return deals;
  }));
  // Vaste volgorde, los van de volgorde van de feeds (anders wint bij gelijke korting de winkel die bovenaan FEEDS staat)
  const opNaam = (a, b) => String(a || "").localeCompare(String(b || ""), "nl");
  const deals = resultaten.flat().sort((a, b) =>
    b.korting - a.korting || Number(a.prijs) - Number(b.prijs) || opNaam(a.naam, b.naam) || opNaam(a.winkelnaam, b.winkelnaam));
  return { deals, debugInfo, stats };
}

module.exports = {
  FEEDS, MERK_MAP, MERK_NAMEN, POPULARITEIT,
  detectMerk, detectTextuur, detectFase, detectBijzonder, tradeTrackerLink, isGeenVoer,
  isHondenvoer, isKattenproduct, dierUitTekst, isVoerVolgensTekst, parsePrijs, parseCSV, parseXML, csvRijen,
  fetchFeed, haalAlleDeals,
};
