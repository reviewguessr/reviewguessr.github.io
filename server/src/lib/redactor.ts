export interface RedactedTextSegment {
  type: 'text';
  value: string;
}

export interface RedactedBlockSegment {
  type: 'redacted';
  /** Visual character length for proportional blackout bar; never leaks original text */
  length: number;
}

export type RedactedSegment = RedactedTextSegment | RedactedBlockSegment;

export interface RedactConfig {
  name: string;
  aliases: string[];
  extraRedactTerms: string[];
}

// Generic words that appear in game titles but should NOT be redacted standalone
// (multi-word phrases containing them ARE still redacted).
const GENERIC_TITLE_STOPWORDS = new Set([
  // English articles/prepositions/common nouns/adjectives
  'the', 'of', 'and', 'in', 'a', 'an', 'to', 'for', 'on', 'at', 'by', 'with', 'from', 'or', 'is', 'it', 'as', 'my', 'we', 'no', 'not', 'all', 'you', 'your', 'that', 'this', 'are', 'be', 'do', 'so', 'up', 'out', 'off', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'zero',
  'edition', 'remastered', 'definitive', 'special', 'complete', 'goty', 'year', 'game', 'games', 'directors', 'director', 'cut', 'enhanced', 'anniversary', 'ultimate', 'collection', 'legendary', 'classic', 'online', 'hd', 'vr', 'dx', 'remake', 'redux', 'original', 'final', 'part', 'chapter', 'episode', 'deluxe', 'gold', 'platinum',
  'simulator', 'simulation', 'survival', 'evolved', 'reborn', 'rising', 'remnant', 'legacy', 'chronicles', 'origins', 'odyssey', 'world', 'worlds', 'war', 'wars', 'life', 'dead', 'death', 'dark', 'light', 'night', 'day', 'days', 'time', 'age', 'ages', 'star', 'stars', 'red', 'blue', 'green', 'black', 'white', 'grey', 'gray', 'iron', 'steel', 'metal', 'blood', 'fire', 'ice', 'frost', 'snow', 'rain', 'storm', 'wind', 'earth', 'sky', 'sea', 'ocean', 'forest', 'city', 'cities', 'town', 'village', 'island', 'land', 'lands', 'house', 'home', 'room', 'tower', 'castle', 'fortress', 'dungeon', 'gate', 'ring', 'blade', 'sword', 'gun', 'guns', 'shield', 'hammer', 'heart', 'hearts', 'soul', 'souls', 'mind', 'shadow', 'shadows', 'ghost', 'evil', 'hell', 'heaven', 'god', 'gods', 'king', 'kings', 'queen', 'prince', 'lord', 'lords', 'knight', 'knights', 'hunter', 'slayer', 'fighter', 'killer', 'warrior', 'soldier', 'hero', 'heroes', 'monster', 'monsters', 'dragon', 'dragons', 'wolf', 'goose', 'goat', 'cat', 'dog', 'dogs', 'bear', 'fish', 'rat', 'rats', 'bug', 'bugs', 'human', 'people', 'party', 'company', 'team', 'squad', 'force', 'forces', 'army', 'empire', 'empires', 'kingdom', 'state', 'nation', 'global', 'total', 'grand', 'super', 'mega', 'ultra', 'hyper', 'mini', 'micro', 'little', 'big', 'great', 'high', 'low', 'long', 'short', 'new', 'old', 'ancient', 'modern', 'future', 'past', 'last', 'first', 'next', 'back', 'left', 'right', 'down', 'over', 'under', 'into', 'away', 'out', 'inside', 'outside', 'beyond', 'above', 'below', 'between', 'through', 'against', 'without', 'within', 'among', 'together', 'alone', 'free', 'open', 'wild', 'lost', 'hidden', 'secret', 'silent', 'blind', 'hollow', 'broken', 'fallen', 'risen', 'alive', 'awake', 'sleeping', 'walking', 'running', 'flying', 'driving', 'racing', 'fighting', 'shooting', 'killing', 'dying', 'crying', 'screaming', 'talking', 'keeping', 'taking', 'making', 'playing', 'working', 'living', 'loving', 'hating', 'fearing', 'waiting', 'watching', 'looking', 'finding', 'coming', 'going', 'entering', 'leaving', 'returning', 'escaping', 'surviving', 'building', 'crafting', 'farming', 'fishing', 'cooking', 'washing', 'cleaning', 'flipping', 'mining', 'digging', 'climbing', 'falling', 'jumping', 'rolling', 'spinning', 'crashing', 'smashing', 'breaking', 'burning', 'freezing', 'melting', 'bleeding', 'breathing', 'dreaming', 'thinking', 'knowing', 'feeling', 'seeing', 'hearing', 'saying', 'telling', 'asking', 'calling', 'naming', 'giving', 'getting', 'having', 'being', 'doing', 'going', 'can', 'will', 'would', 'could', 'should', 'may', 'might', 'must',
  'euro', 'american', 'truck', 'car', 'cars', 'bus', 'train', 'ship', 'ships', 'plane', 'boat', 'bike', 'space', 'planet', 'universe', 'galaxy', 'moon', 'sun', 'mars', 'venus', 'jupiter', 'saturn', 'pluto', 'meteor', 'comet', 'orbit', 'rocket', 'station', 'base', 'camp', 'shelter', 'vault', 'bunker', 'island', 'valley', 'mountain', 'hill', 'hills', 'river', 'lake', 'woods', 'jungle', 'desert', 'swamp', 'cave', 'mine', 'road', 'street', 'avenue', 'bridge', 'wall', 'door', 'window', 'floor', 'roof', 'table', 'chair', 'bed', 'box', 'bag', 'key', 'lock', 'chain', 'rope', 'wire', 'pipe', 'tube', 'bar', 'stick', 'stone', 'rock', 'sand', 'mud', 'dirt', 'dust', 'ash', 'smoke', 'steam', 'water', 'oil', 'gas', 'gold', 'silver', 'copper', 'coal', 'wood', 'tree', 'leaf', 'grass', 'flower', 'seed', 'fruit', 'food', 'meat', 'bread', 'milk', 'egg', 'cake', 'pie', 'soup', 'pizza', 'burger', 'fish', 'beer', 'wine', 'tea', 'coffee', 'sugar', 'salt', 'spice', 'paper', 'papers', 'book', 'books', 'page', 'note', 'letter', 'card', 'cards', 'coin', 'money', 'cash', 'price', 'cost', 'pay', 'buy', 'sell', 'shop', 'store', 'market', 'bank', 'tax', 'debt', 'loan', 'rich', 'poor', 'cheap', 'worth', 'value', 'deal', 'sale', 'gift', 'prize', 'award', 'rank', 'level', 'score', 'point', 'points', 'win', 'lose', 'draw', 'tie', 'beat', 'hit', 'miss', 'shot', 'kill', 'die', 'dead', 'live', 'heal', 'hurt', 'pain', 'fear', 'hope', 'love', 'hate', 'rage', 'fury', 'wrath', 'sin', 'sins', 'crime', 'law', 'rule', 'rules', 'order', 'chaos', 'peace', 'truth', 'lie', 'lies', 'fact', 'myth', 'tale', 'story', 'plot', 'lore', 'end', 'start', 'begin', 'quest', 'mission', 'task', 'job', 'work', 'duty', 'honor', 'glory', 'pride', 'shame', 'guilt', 'grief', 'joy', 'fun', 'joke', 'meme', 'bug', 'glitch', 'lag', 'fps', 'ping', 'mod', 'mods', 'dlc', 'map', 'maps', 'mode', 'boss', 'loot', 'drop', 'item', 'gear', 'skin', 'pack', 'pass', 'tier', 'meta', 'nerf', 'buff', 'op', 'gg', 'ez', 'wp', 'afk', 'npc', 'ai', 'bot', 'bots', 'dev', 'devs',
  'vs', 'er', 'ac', 'le', 'gd', 'ct', 'ds', 'df', 'gr', 'ln', 'mp', 'rl', 'wt', 'hm', 'aw', 'it', 'me', 'us', 'uk', 'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix', 'xi', 'xv', 'xx',
  'craft', 'mine', 'raft', 'rust', 'prey', 'risk', 'control', 'inside', 'journey', 'stray', 'squad', 'hunt', 'dredge', 'tunic', 'witness', 'braid', 'limbo', 'fez', 'soma', 'gris', 'sifu', 'fable', 'rift', 'haze', 'rage', 'doom', 'quake', 'halo', 'fears', 'fear', 'cry', 'far', 'watch', 'max', 'payne', 'alan', 'wake', 'dave', 'diver', 'lamb', 'cult', 'slime', 'rancher', 'goat', 'goose', 'hat', 'hike', 'meat', 'boy', 'castle', 'plant', 'plants', 'zombie', 'zombies', 'beam', 'drive', 'zoo', 'coaster', 'farm', 'farming', 'supermarket', 'house', 'flipper', 'power', 'wash', 'content', 'warning', 'chained', 'buckshot', 'roulette', 'crab', 'duck', 'escape', 'keep', 'nobody', 'explodes', 'were', 'here', 'club', 'literature', 'moon', 'short', 'untitled', 'people', 'playground', 'summer', 'winter', 'spring', 'autumn', 'fall', 'guys', 'animals', 'gang', 'beasts', 'flat', 'wallpaper', 'engine', 'hotline', 'miami', 'wrong', 'number', 'zero', 'katana', 'faster', 'than', 'breach', 'empires', 'rome', 'shogun', 'heroes', 'manor', 'lords', 'space', 'engineers', 'shelter', 'plague', 'inc', 'five', 'nights', 'poppy', 'playtime', 'machine', 'ink', 'evil', 'within', 'chrono', 'trigger', 'ghost', 'recon', 'worms', 'tabletop', 'grim', 'dawn', 'epoch', 'gunfire', 'first', 'descendant', 'marvel', 'rivals', 'path', 'exile', 'elder', 'scrolls', 'theft', 'auto', 'counter', 'strike', 'portal', 'half', 'team', 'rainbow', 'siege', 'daylight', 'apex', 'legends', 'call', 'battlefield', 'mount', 'dying', 'forest', 'among', 'lethal', 'spider', 'man', 'remains', 'strange', 'way', 'takes', 'deep', 'rock', 'galactic', 'slay', 'spire', 'vampire', 'survivors', 'binding', 'cells', 'enter', 'disco', 'outer', 'wilds', 'blind', 'will', 'wisps', 'eternal', 'resident', 'hill', 'devil', 'solid', 'phantom', 'stranding', 'like', 'black', 'tsushima', 'zero', 'gone', 'uncharted', 'armored', 'core', 'divinity', 'mass', 'effect', 'infinite', 'arkham', 'asylum', 'middle', 'mordor', 'flag', 'metro', 'tomb', 'raider', 'fallen', 'battlefront', 'monster', 'world', 'rise', 'war', 'thunder', 'rocket', 'league', 'horizon', 'skylines', 'this', 'please', 'return', 'stanley', 'parable', 'remains', 'nightmares', 'dont', 'starve', 'oxygen', 'included', 'project', 'seven', 'long', 'sons', 'hell', 'let', 'loose', 'ready', 'payday', 'no', 'mans', 'kingdom', 'come', 'deliverance', 'dogma', 'mesa', 'ops', 'source', 'sleeping', 'dogs', 'mafia', 'hitman', 'assassination', 'fantasy', 'desert', 'street', 'mortal', 'kombat', 'guilty', 'gear', 'strive', 'human', 'overcooked', 'plague', 'tale', 'innocence', 'requiem', 'sacrifice',
  // Common Turkish words that shouldn't be redacted standalone
  'oyun', 'oyunu', 'oyunun', 'oyunda', 'oyundan', 'oyunlar', 'bir', 've', 'ile', 'için', 'çok', 'ama', 'fakat', 'gibi', 'daha', 'en', 'bu', 'şu', 'o', 'de', 'da', 'ki', 'mi', 'mı', 'mu', 'mü', 'var', 'yok', 'iyi', 'kötü', 'güzel', 'harika', 'mükemmel', 'süper', 'büyük', 'küçük', 'yeni', 'eski', 'son', 'ilk', 'tek', 'hep', 'hiç', 'her', 'ben', 'sen', 'biz', 'siz', 'onlar', 'kedi', 'köpek', 'hayalet', 'zombi', 'silah', 'araba', 'tır', 'kamyon', 'uçak', 'gemi', 'ev', 'şehir', 'köy', 'orman', 'deniz', 'dağ', 'yol', 'su', 'ateş', 'kan', 'ölüm', 'hayat', 'zaman', 'gün', 'gece', 'yıl', 'saat', 'para', 'fiyat', 'ucuz', 'pahalı', 'indirim', 'hikaye', 'grafik', 'ses', 'müzik', 'karakter', 'düşman', 'arkadaş', 'insan', 'adam', 'kadın', 'çocuk', 'kral', 'savaş', 'dünya', 'uzay', 'yıldız', 'güneş', 'ay',
]);

// Certain iconic single-word game titles SHOULD be redacted even if they look like a word,
// ONLY when they are the game's exact title or very specific (e.g. 'rust', 'portal', 'prey', 'subnautica', 'terraria', 'factorio', 'satisfactory', 'rimworld', 'stellaris', 'valheim', 'hades', 'celeste', 'undertale', 'sekiro', 'cuphead', 'omori', 'balatro', 'noita', 'tunic', 'signalis', 'sifu', 'dredge', 'kenshi', 'barotrauma', 'mordhau', 'starbound', 'astroneer', 'brotato', 'palworld', 'helldivers', 'outlast', 'amnesia', 'bioshock', 'dishonored', 'stalker', 'warframe', 'forza', 'frostpunk', 'firewatch', 'inscryption', 'payday', 'borderlands', 'starfield', 'oblivion', 'morrowind', 'mafia', 'hitman', 'tekken', 'brawlhalla', 'overcooked', 'xcom', 'kerbal', 'teardown', 'bloons', 'vrchat', 'oneshot', 'vermintide', 'darktide', 'chivalry', 'nioh', 'superhot', 'ghostrunner', 'snowrunner', 'witcher', 'cyberpunk', 'skyrim', 'bannerlord', 'warband', 'phasmophobia', 'ultrakill', 'titanfall', 'fallout', 'hogwarts', 'destiny', 'beamng', 'zomboid', 'dayz', 'arma', 'dota', 'warhammer', 'diablo', 'wolcen', 'stray', 'raft', 'rust', 'doom', 'soma', 'gris', 'limbo', 'braid', 'doki', 'alan', 'yakuza', 'persona', 'nier', 'splinter', 'metaphor', 'fnaf', 'unturned', 'trove', 'paladins', 'overwatch', 'darkwood', 'poppy', 'bendy', 'spiro', 'chrono', 'primordia').
// Notice: if a game's ENTIRE name is a single word (e.g. "Rust", "Stray", "Raft", "Prey", "Control", "DOOM", "Portal", "Hades", "Squad", "Inside", "Journey"),
// we ALWAYS include the full game name as a redaction term (with strict case-insensitive word boundary).

/**
 * Character-by-character Turkish + diacritic fold preserving 1-to-1 index mapping
 * back to the original string.
 */
function foldWithIndexMap(input: string): { folded: string; origIndex: number[] } {
  let folded = '';
  const origIndex: number[] = [];

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    // Skip combining dot above (\u0307) if it appears after i/İ
    if (ch === '\u0307') continue;

    let mapped: string;
    switch (ch) {
      case 'İ':
      case 'I':
      case 'ı':
      case 'i':
        mapped = 'i';
        break;
      case 'Ş':
      case 'ş':
        mapped = 's';
        break;
      case 'Ğ':
      case 'ğ':
        mapped = 'g';
        break;
      case 'Ü':
      case 'ü':
        mapped = 'u';
        break;
      case 'Ö':
      case 'ö':
        mapped = 'o';
        break;
      case 'Ç':
      case 'ç':
        mapped = 'c';
        break;
      case '’':
      case '‘':
      case '`':
        mapped = "'";
        break;
      case '–':
      case '—':
        mapped = '-';
        break;
      default:
        mapped = ch.toLowerCase();
        // If lowercasing produces >1 char (rare), take first char
        if (mapped.length > 1) mapped = mapped[0];
        break;
    }
    folded += mapped;
    origIndex.push(i);
  }
  // Sentinel end index
  origIndex.push(input.length);
  return { folded, origIndex };
}

export function foldText(input: string): string {
  return foldWithIndexMap(input).folded;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[a-z0-9]/i.test(ch);
}

// Turkish agglutinative suffixes (folded to ASCII) + English possessive/plural suffixes
const TURKISH_SUFFIX_ATOM =
  "(?:lar|ler|daki|deki|taki|teki|dan|den|tan|ten|nin|nun|nün|sin|sun|sün|yla|yle|yiz|yuz|miz|muz|niz|nuz|lik|luk|siz|suz|cik|cuk|dir|dur|tir|tur|mi|mu|da|de|ta|te|la|le|ya|ye|yi|yu|in|un|im|um|si|su|ca|ce|ci|cu|li|lu|ki|i|u|a|e)";

/**
 * Series whose name alone gives the answer away ("best Resident Evil so far" on Resident Evil 4).
 * A series is only redacted in reviews of games whose own title contains it.
 */
const SERIES_NAMES = [
  'age of empires', 'arkham', 'ark', 'armored core', 'assassins creed', 'baldurs gate', 'battlefield',
  'battlefront', 'bioshock', 'borderlands', 'call of duty', 'civilization', 'command & conquer',
  'company of heroes', 'counter strike', 'crusader kings', 'cities skylines', 'dark souls', 'darksiders',
  'dawn of war', 'dead by daylight', 'dead island', 'dead rising', 'dead space', 'destiny', 'deus ex', 'devil may cry',
  'diablo', 'dishonored', 'divinity', 'don\'t starve', 'doom', 'dragon age', 'dragon ball', 'dragons dogma',
  'dying light', 'elder scrolls', 'europa universalis', 'f1', 'fallout', 'far cry', 'farming simulator',
  'final fantasy', 'football manager', 'forza', 'forza horizon', 'ghost recon', 'god of war',
  'grand theft auto', 'half life', 'hearts of iron', 'hitman', 'hotline miami', 'just cause',
  'kingdom come', 'left 4 dead', 'life is strange', 'little nightmares', 'mafia', 'mass effect',
  'max payne', 'metal gear', 'metro', 'middle earth', 'monster hunter', 'mortal kombat', 'mount & blade',
  'mount blade', 'need for speed', 'ori', 'outlast', 'payday', 'persona', 'plants vs zombies', 'planet zoo',
  'portal', 'rainbow six', 'red dead', 'red dead redemption', 'resident evil', 'saints row', 'silent hill',
  'sniper elite', 'south park', 'star wars', 'street fighter', 'subnautica', 'team fortress', 'tekken',
  'the forest', 'the last of us', 'the sims', 'the witcher', 'witcher', 'titanfall', 'tom clancys', 'tomb raider',
  'total war', 'uncharted', 'warhammer', 'watch dogs', 'wolfenstein', 'world of tanks', 'world of warships',
  'yakuza', 'zoo tycoon',
];

/** Entry names too ordinary to hide on their own ("Monster Hunter: World", "Mortal Kombat Online") */
const PLAIN_ENTRY_NAMES = new Set([
  'world', 'online', 'remake', 'legends', 'collection', 'legacy', 'enhanced', 'trilogy', 'classic',
  'evolved', 'unleashed', 'definitive', 'remastered', 'edition', 'source', 'simulator', 'horizon', 'online',
]);

function seriesTerms(foldedTitle: string): string[] {
  const title = foldedTitle.replace(/'/g, '').replace(/[^a-z0-9&]+/g, ' ').trim();
  const out: string[] = [];
  for (const series of SERIES_NAMES) {
    const name = series.replace(/'/g, '');
    const at = ` ${title} `.indexOf(` ${name} `);
    if (at < 0) continue;
    out.push(series);
    // "Assassin's Creed Odyssey" is also called just "Odyssey"
    const rest = title.slice(at + name.length).trim().split(' ');
    if (rest.length === 1 && rest[0].length >= 5 && /^[a-z]+$/.test(rest[0]) && !PLAIN_ENTRY_NAMES.has(rest[0])) {
      out.push(rest[0]);
    }
  }
  // "Portal 2" / "Battlefield 2042": the name without its number
  const numbered = title.match(/^(.{4,}?) (?:\d+|ii|iii|iv|v|vi|vii|viii|ix|x|xv|xvi)$/);
  if (numbered) out.push(numbered[1]);
  return out;
}

// What may follow a number that counts something instead of naming a sequel
const NOT_A_SEQUEL =
  '[0-9]|[.,:/%+][0-9]|\\s*(?:saat|sa\\b|dk|dakika|gun|hafta|ay\\b|yil|sene|kez|kere|defa|kisi|tl|lira|dolar|gb|fps|hours?|hrs?|h\\b|min|days?|weeks?|months?|years?|times?|people|players|friends|bucks|dollars|out of|\\/)';

/**
 * Extract clean redaction terms from game title, aliases, and extraRedactTerms.
 */
export function buildRedactionTerms(cfg: RedactConfig): string[] {
  const terms = new Set<string>();

  const addTerm = (rawTerm: string, allowSingleWordEvenIfCommon = false) => {
    const cleaned = foldText(rawTerm)
      .replace(/['’]s\b/g, '')
      .replace(/[^a-z0-9\s\-:&.']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 2) return;

    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length === 1) {
      const w = words[0].replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
      if (w.length < 2) return;
      if (!allowSingleWordEvenIfCommon && GENERIC_TITLE_STOPWORDS.has(w)) {
        return;
      }
      // Don't redact pure single numbers like "2" or "3"
      if (/^\d+$/.test(w)) return;
      terms.add(w);
    } else {
      terms.add(cleaned);
    }
  };

  // 1. Full game title (always redact)
  const foldedName = foldText(cfg.name);
  const titleWithoutEdition = foldedName
    .replace(/\b(?:game of the year|definitive|special|complete|enhanced|ultimate|anniversary|legendary|director's cut|remastered|classic|goty|redux|intergrade|the final cut)\b.*$/i, '')
    .replace(/[:\-–—]+$/, '')
    .trim();

  const isSingleWordTitle = titleWithoutEdition.split(/\s+/).filter(Boolean).length === 1;
  addTerm(cfg.name, true);
  if (titleWithoutEdition.length >= 3) {
    addTerm(titleWithoutEdition, isSingleWordTitle);
  }

  for (const series of seriesTerms(titleWithoutEdition)) {
    addTerm(series, true);
  }

  // Split subtitle around colon or dash (e.g. "The Witcher 3: Wild Hunt" -> "The Witcher 3", "Wild Hunt")
  const parts = titleWithoutEdition.split(/[:\-]/).map((p) => p.trim()).filter((p) => p.length >= 3);
  for (const part of parts) {
    const partWords = part.split(/\s+/).filter(Boolean);
    if (partWords.length >= 2) {
      addTerm(part, false);
    } else if (partWords.length === 1 && !GENERIC_TITLE_STOPWORDS.has(partWords[0])) {
      addTerm(partWords[0], false);
    }
  }

  // Distinctive single words from title (len >= 4 and not generic stopword)
  const titleWords = titleWithoutEdition
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !GENERIC_TITLE_STOPWORDS.has(w) && !/^\d+$/.test(w));
  for (const w of titleWords) {
    terms.add(w);
  }

  // 2. Aliases
  for (const alias of cfg.aliases) {
    const folded = foldText(alias).trim();
    if (folded.length < 2) continue;
    // Skip ultra-ambiguous 2-letter stopwords for redaction (still used in autocomplete)
    if (folded.length === 2 && GENERIC_TITLE_STOPWORDS.has(folded)) continue;
    addTerm(alias, folded.length >= 3 && !GENERIC_TITLE_STOPWORDS.has(folded));
  }

  // 3. Extra redact terms (characters, studios, locations)
  for (const extra of cfg.extraRedactTerms) {
    const folded = foldText(extra).trim();
    if (folded.length < 2) continue;
    if (folded.length <= 2 && GENERIC_TITLE_STOPWORDS.has(folded)) continue;
    // Allow explicit extra terms unless they are tiny ambiguous words
    if (folded.split(/\s+/).length === 1 && folded.length <= 3 && GENERIC_TITLE_STOPWORDS.has(folded)) {
      continue;
    }
    addTerm(extra, true);
  }

  // Sort longest first so multi-word phrases win over sub-terms
  return Array.from(terms).sort((a, b) => b.length - a.length);
}

interface Span {
  start: number;
  end: number;
}

/** Title words that only point to the game in their plural: "Minion Masters", "Crab Champions" */
const EVERYDAY_SINGULARS = new Set([
  'master', 'champion', 'resource', 'friend', 'sweeper', 'assassin', 'texture', 'legend', 'survivor',
  'battleground', 'kingdom', 'raider', 'escapist', 'theft',
]);

/**
 * Players split one-word names and drop the plural: "Aim Lab" for Aimlabs, "Under Tale" for
 * Undertale. Short words are left alone, their pieces turn up in ordinary sentences.
 */
function looseSpelling(word: string): string | null {
  if (!/^[a-z]{7,}$/.test(word)) return null;
  const singular = word.slice(0, -1);
  const plural =
    word.endsWith('s') &&
    !word.endsWith('ss') &&
    !GENERIC_TITLE_STOPWORDS.has(singular) &&
    !EVERYDAY_SINGULARS.has(singular);
  const letters = plural ? singular : word;
  return letters.split('').join('[\\s\\-]?') + (plural ? 's?' : '');
}

/**
 * Redact game identifiers, aliases, and extra terms from a review.
 * Case-insensitive, Unicode/Turkish-folded, word-boundary + Turkish/English suffix aware.
 * Returns structured segments that never expose the redacted word text.
 */
export function redactReviewText(text: string, cfg: RedactConfig): RedactedSegment[] {
  if (!text) return [];

  const terms = buildRedactionTerms(cfg);
  if (terms.length === 0) {
    return [{ type: 'text', value: text }];
  }

  const { folded, origIndex } = foldWithIndexMap(text);
  const spans: Span[] = [];

  for (const term of terms) {
    // Allow flexible whitespace/punctuation between words in multi-word terms
    // e.g. "counter-strike 2" matches "counter strike 2" or "counter-strike 2"
    const tokenParts = term
      .split(/[\s\-:&]+/)
      .filter(Boolean)
      .map((t) => looseSpelling(t) ?? escapeRegex(t).replace(/'/g, "'?"));
    if (tokenParts.length === 0) continue;
    const corePattern = tokenParts.join("(?:'?s)?[\\s\\-:.&]*");

    // Allow Turkish apostrophe suffixes for any term (e.g. "CS2'de", "RDR2'yi", "Skyrim'in"),
    // and direct agglutinative suffixes without apostrophe for terms >= 4 chars (or digits-ending aliases like cs2de, rdr2yi, ets2de)
    const allowBareTurkishSuffix = term.length >= 4 || /\d$/.test(term);
    const bareSuffix = `(?:'[a-z]{1,12}|${TURKISH_SUFFIX_ATOM}{1,3}|s|es)?`;
    const plainSuffix = allowBareTurkishSuffix ? bareSuffix : `(?:'[a-z]{1,12}|'s)?`;
    // Sequel numbers belong to the title: "kcd1", "kcd2de", "Mafia 2", but not "Skyrim 5 saat"
    const suffixPattern = /\d$/.test(term)
      ? plainSuffix
      : `(?:(?:\\d{1,2}|\\s(?:20[3-9]\\d|[2-9]|ii|iii|iv)(?!${NOT_A_SEQUEL}))${bareSuffix}|${plainSuffix})`;

    const regex = new RegExp(`(${corePattern}${suffixPattern})`, 'g');

    let match: RegExpExecArray | null;
    while ((match = regex.exec(folded)) !== null) {
      const mStart = match.index;
      const mEnd = mStart + match[0].length;

      // Enforce word boundaries on both sides in folded string
      const prevChar = mStart > 0 ? folded[mStart - 1] : undefined;
      const nextChar = mEnd < folded.length ? folded[mEnd] : undefined;

      if (isWordChar(prevChar) || isWordChar(nextChar)) {
        continue;
      }

      // Map back to original string offsets
      const origStart = origIndex[mStart];
      const origEnd = origIndex[mEnd];
      if (origEnd > origStart) {
        spans.push({ start: origStart, end: origEnd });
      }
    }
  }

  if (spans.length === 0) {
    return [{ type: 'text', value: text }];
  }

  // Sort and merge overlapping spans
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (!last || s.start > last.end) {
      merged.push({ ...s });
    } else if (s.end > last.end) {
      last.end = s.end;
    }
  }

  // Build structured segments (NEVER include original text inside redacted blocks)
  const segments: RedactedSegment[] = [];
  let cursor = 0;

  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({ type: 'text', value: text.slice(cursor, span.start) });
    }
    const rawLen = span.end - span.start;
    // Clamp length between 3 and 22 so single bars stay clean while remaining proportional
    const visualLen = Math.max(3, Math.min(22, rawLen));
    segments.push({ type: 'redacted', length: visualLen });
    cursor = span.end;
  }

  if (cursor < text.length) {
    segments.push({ type: 'text', value: text.slice(cursor) });
  }

  return segments;
}

/**
 * Helper to measure how much of the review got redacted.
 * If > 55% of characters are redacted, the review might be unplayable / unreadable.
 */
export function getRedactionRatio(segments: RedactedSegment[]): number {
  let total = 0;
  let redacted = 0;
  for (const seg of segments) {
    if (seg.type === 'text') {
      const len = seg.value.trim().length;
      total += len;
    } else {
      total += seg.length;
      redacted += seg.length;
    }
  }
  return total === 0 ? 0 : redacted / total;
}
