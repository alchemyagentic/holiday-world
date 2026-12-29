// Santa's Sketch & Guess (Holiday Pictionary) — Prompt Decks, Fuzzy Matcher,
// Anti-Spoiler Filter, 5-Mode Metadata & Gemini Vision Santa AI
// Zero-AI fallback: all 60 built-in prompts, fuzzy typo matching & Santa captions run at $0.00.

const GAME_MODES = [
  {
    id: 'kids',
    name: 'Kids Mode',
    emoji: '🧸',
    badge: 'Ages 6–8+',
    desc: 'Simple, visual holiday favorites! Family guesses live on phones.',
    defaultDeck: 'kids',
    santaGuessesToWin: false,
    teamCoop: false,
  },
  {
    id: 'chaos',
    name: 'Family Chaos',
    emoji: '🤪',
    badge: 'Party Laughs',
    desc: 'Hilarious holiday mashups & silly scenes with Santa heckling!',
    defaultDeck: 'chaos',
    santaGuessesToWin: false,
    teamCoop: false,
  },
  {
    id: 'all-ages',
    name: 'All-Ages Mix',
    emoji: '🎲',
    badge: 'Everyone',
    desc: 'Shuffles Kids classics + Family Chaos for the whole family!',
    defaultDeck: 'all-ages',
    santaGuessesToWin: false,
    teamCoop: false,
  },
  {
    id: 'beat-santa',
    name: 'Beat Santa',
    emoji: '🎅',
    badge: 'Co-Op / Solo',
    desc: 'Draw fast and help Santa guess your doodle before time runs out!',
    defaultDeck: 'kids',
    santaGuessesToWin: true,
    teamCoop: false,
  },
  {
    id: 'coop-vs-santa',
    name: 'Family vs. Santa',
    emoji: '🤝',
    badge: 'Team Co-Op',
    desc: 'Team up! Family races to guess the drawing before Santa beats you!',
    defaultDeck: 'all-ages',
    santaGuessesToWin: true,
    teamCoop: true,
  },
];

const VALID_MODE_IDS = new Set(GAME_MODES.map((m) => m.id));

const DECKS = [
  {
    id: 'kids',
    name: 'Kids Mode',
    emoji: '🧸',
    badge: 'Ages 6–8+',
    desc: 'Simple, visual holiday favorites for everyone!',
  },
  {
    id: 'chaos',
    name: 'Family Chaos',
    emoji: '🤪',
    badge: 'Party Laughs',
    desc: 'Hilarious holiday mashups & silly scenes!',
  },
  {
    id: 'all-ages',
    name: 'All-Ages Mix',
    emoji: '🎲',
    badge: 'Best of Both',
    desc: 'Shuffles Kids classics + Family Chaos!',
  },
];

const PROMPTS = [
  // =========================================================================
  // KIDS MODE (Simple, super visual 6–8yo prompts)
  // =========================================================================
  {
    id: 'kid-01',
    deck: 'kids',
    word: 'Snowman',
    emoji: '⛄',
    hint: 'Three snowballs stacked up with a carrot nose!',
    aliases: ['frosty', 'frosty the snowman', 'snow man', 'snow person'],
  },
  {
    id: 'kid-02',
    deck: 'kids',
    word: "Santa's Sleigh",
    emoji: '🛷',
    hint: 'A red flying sled full of toys!',
    aliases: ['sleigh', 'santa sleigh', 'santas sleigh', 'christmas sleigh', 'flying sleigh', 'sled'],
  },
  {
    id: 'kid-03',
    deck: 'kids',
    word: 'Candy Cane',
    emoji: '🍬',
    hint: 'Red and white striped hook treat!',
    aliases: ['candycane', 'peppermint stick', 'candy stick', 'striped candy'],
  },
  {
    id: 'kid-04',
    deck: 'kids',
    word: 'Penguin',
    emoji: '🐧',
    hint: 'A cute black-and-white waddling snow bird!',
    aliases: ['baby penguin', 'winter penguin', 'snow bird'],
  },
  {
    id: 'kid-05',
    deck: 'kids',
    word: 'Christmas Tree',
    emoji: '🎄',
    hint: 'A big green triangle tree with a star on top!',
    aliases: ['tree', 'xmas tree', 'pine tree', 'evergreen tree', 'holiday tree', 'christmastree'],
  },
  {
    id: 'kid-06',
    deck: 'kids',
    word: 'Gingerbread Man',
    emoji: '🍪',
    hint: 'A smiling brown cookie person with icing buttons!',
    aliases: ['gingerbread', 'gingerbread cookie', 'cookie man', 'ginger bread man', 'gingerbreadman'],
  },
  {
    id: 'kid-07',
    deck: 'kids',
    word: 'Rudolph',
    emoji: '🦌',
    hint: 'A reindeer with a big glowing red nose!',
    aliases: ['red nosed reindeer', 'rudolph the red nosed reindeer', 'rudolph the reindeer', 'reindeer', 'red nose reindeer'],
  },
  {
    id: 'kid-08',
    deck: 'kids',
    word: 'Christmas Present',
    emoji: '🎁',
    hint: 'A square box with a ribbon and big bow!',
    aliases: ['present', 'gift', 'gift box', 'wrapped gift', 'christmas gift', 'box with bow'],
  },
  {
    id: 'kid-09',
    deck: 'kids',
    word: 'Stocking',
    emoji: '🧦',
    hint: 'A big red Christmas sock hanging by the fire!',
    aliases: ['christmas stocking', 'sock', 'santa stocking', 'holiday sock'],
  },
  {
    id: 'kid-10',
    deck: 'kids',
    word: 'Snowflake',
    emoji: '❄️',
    hint: 'A sparkly six-pointed winter crystal!',
    aliases: ['snow flake', 'snow crystal', 'ice crystal'],
  },
  {
    id: 'kid-11',
    deck: 'kids',
    word: 'Hot Cocoa',
    emoji: '☕',
    hint: 'A warm mug with steam and marshmallows!',
    aliases: ['hot chocolate', 'cocoa', 'mug', 'chocolate milk', 'cup of cocoa', 'marshmallows'],
  },
  {
    id: 'kid-12',
    deck: 'kids',
    word: 'Santa Hat',
    emoji: '🎅',
    hint: 'A red pointy hat with a fluffy white pom-pom!',
    aliases: ['christmas hat', 'red hat', 'elf hat', 'santahat'],
  },
  {
    id: 'kid-13',
    deck: 'kids',
    word: 'Christmas Elf',
    emoji: '🧝',
    hint: 'Santa’s little helper with pointy ears!',
    aliases: ['elf', 'santa elf', 'buddy the elf', 'santas helper', 'holiday elf'],
  },
  {
    id: 'kid-14',
    deck: 'kids',
    word: 'Wreath',
    emoji: '🎀',
    hint: 'A green circle for the front door with a red bow!',
    aliases: ['christmas wreath', 'door wreath', 'holly wreath', 'holiday wreath'],
  },
  {
    id: 'kid-15',
    deck: 'kids',
    word: 'Christmas Star',
    emoji: '⭐',
    hint: 'A bright glowing golden star!',
    aliases: ['star', 'gold star', 'tree topper', 'shining star', 'north star'],
  },
  {
    id: 'kid-16',
    deck: 'kids',
    word: 'Fireplace',
    emoji: '🔥',
    hint: 'Bricks with a cozy glowing fire inside!',
    aliases: ['fire place', 'hearth', 'chimney fire', 'mantel', 'fire'],
  },
  {
    id: 'kid-17',
    deck: 'kids',
    word: 'Igloo',
    emoji: '🧊',
    hint: 'A round house made of snow blocks!',
    aliases: ['ice house', 'snow house', 'ice dome'],
  },
  {
    id: 'kid-18',
    deck: 'kids',
    word: 'Polar Bear',
    emoji: '🐻‍❄️',
    hint: 'A big fluffy white snow bear!',
    aliases: ['bear', 'white bear', 'snow bear', 'polarbear'],
  },
  {
    id: 'kid-19',
    deck: 'kids',
    word: 'Mitten',
    emoji: '🧤',
    hint: 'A cozy winter glove with a thumb!',
    aliases: ['mittens', 'glove', 'gloves', 'winter glove', 'winter mitten'],
  },
  {
    id: 'kid-20',
    deck: 'kids',
    word: 'Jingle Bell',
    emoji: '🔔',
    hint: 'A shiny golden bell that rings!',
    aliases: ['bell', 'bells', 'jingle bells', 'christmas bell', 'sleigh bell'],
  },
  {
    id: 'kid-21',
    deck: 'kids',
    word: 'Ice Skates',
    emoji: '⛸️',
    hint: 'Winter boots with shiny blades on the bottom!',
    aliases: ['ice skate', 'skates', 'skate', 'skating', 'iceskates'],
  },
  {
    id: 'kid-22',
    deck: 'kids',
    word: 'Chimney',
    emoji: '🏠',
    hint: 'A brick tube on top of a snowy roof with smoke!',
    aliases: ['roof chimney', 'brick chimney', 'smokestack'],
  },
  {
    id: 'kid-23',
    deck: 'kids',
    word: 'Snow Globe',
    emoji: '🔮',
    hint: 'A glass ball on a stand with snow inside!',
    aliases: ['snowglobe', 'glass ball', 'christmas globe'],
  },
  {
    id: 'kid-24',
    deck: 'kids',
    word: 'Ornament',
    emoji: '🔴',
    hint: 'A round shiny ball hanging from a hook!',
    aliases: ['christmas ornament', 'bauble', 'tree ornament', 'christmas ball', 'bulb'],
  },
  {
    id: 'kid-25',
    deck: 'kids',
    word: 'Gingerbread House',
    emoji: '🏡',
    hint: 'A little cookie house decorated with candy!',
    aliases: ['candy house', 'cookie house', 'gingerbreadhouse'],
  },
  {
    id: 'kid-26',
    deck: 'kids',
    word: 'Santa Claus',
    emoji: '🎅',
    hint: 'Big white beard, red suit, and rosy cheeks!',
    aliases: ['santa', 'father christmas', 'saint nick', 'st nick', 'kris kringle'],
  },
  {
    id: 'kid-27',
    deck: 'kids',
    word: 'Angel',
    emoji: '👼',
    hint: 'Wings and a glowing halo!',
    aliases: ['christmas angel', 'tree angel', 'halo'],
  },
  {
    id: 'kid-28',
    deck: 'kids',
    word: 'Milk and Cookies',
    emoji: '🥛',
    hint: 'A tall glass of milk next to a plate of cookies!',
    aliases: ['cookies and milk', 'cookies', 'santa cookies', 'cookie plate', 'milk'],
  },
  {
    id: 'kid-29',
    deck: 'kids',
    word: 'Snow Sled',
    emoji: '🛷',
    hint: 'A wooden board for zipping down a snowy hill!',
    aliases: ['sled', 'toboggan', 'sledding', 'snowboard'],
  },
  {
    id: 'kid-30',
    deck: 'kids',
    word: 'North Pole',
    emoji: '🧭',
    hint: 'A striped barber-pole sign in the snow!',
    aliases: ['north pole sign', 'northpole', 'pole sign'],
  },

  // =========================================================================
  // FAMILY / CHAOS MODE (Funny holiday mashups & party laugh scenes!)
  // =========================================================================
  {
    id: 'chaos-01',
    deck: 'chaos',
    word: 'Elf Stuck in Chimney',
    emoji: '🧝',
    hint: 'Two pointy elf shoes poking straight out of a brick chimney!',
    aliases: ['elf in chimney', 'stuck in chimney', 'santa stuck in chimney', 'elf chimney'],
  },
  {
    id: 'chaos-02',
    deck: 'chaos',
    word: 'Grumpy Reindeer',
    emoji: '🦌',
    hint: 'Antlers, crossed arms, and super angry eyebrows!',
    aliases: ['angry reindeer', 'mad reindeer', 'annoyed reindeer', 'mean reindeer'],
  },
  {
    id: 'chaos-03',
    deck: 'chaos',
    word: 'Snowball Fight',
    emoji: '❄️',
    hint: 'Stick figures throwing snowballs everywhere!',
    aliases: ['snow ball fight', 'snowballfight', 'throwing snowballs', 'snowball battle'],
  },
  {
    id: 'chaos-04',
    deck: 'chaos',
    word: 'Dog Eating Presents',
    emoji: '🐾',
    hint: 'A naughty pup chomping a wrapped box with torn paper!',
    aliases: ['dog eating gifts', 'dog opening presents', 'puppy eating presents', 'dog chewing present', 'dog eats presents'],
  },
  {
    id: 'chaos-05',
    deck: 'chaos',
    word: 'Cat Attacking Christmas Tree',
    emoji: '🐱',
    hint: 'A mischievous kitty knocking over a decorated tree!',
    aliases: ['cat in christmas tree', 'cat climbing tree', 'cat knocking over tree', 'cat destroying tree', 'cat attacking tree'],
  },
  {
    id: 'chaos-06',
    deck: 'chaos',
    word: 'Santa Stuck in Traffic',
    emoji: '🚗',
    hint: 'A sleigh honking behind a line of cars!',
    aliases: ['sleigh in traffic', 'santa traffic jam', 'christmas traffic', 'traffic jam'],
  },
  {
    id: 'chaos-07',
    deck: 'chaos',
    word: 'Melting Snowman',
    emoji: '💧',
    hint: 'A puddle with a carrot nose, hat, and sad eyes!',
    aliases: ['melted snowman', 'snowman melting', 'snowman puddle'],
  },
  {
    id: 'chaos-08',
    deck: 'chaos',
    word: 'Tangled Christmas Lights',
    emoji: '💡',
    hint: 'A giant messy knot of colorful glowing bulbs!',
    aliases: ['tangled lights', 'christmas lights', 'messy lights', 'string lights'],
  },
  {
    id: 'chaos-09',
    deck: 'chaos',
    word: 'Ugly Christmas Sweater',
    emoji: '🧶',
    hint: 'A wild sweater covered in zigzags, trees, and pom-poms!',
    aliases: ['ugly sweater', 'christmas sweater', 'holiday sweater'],
  },
  {
    id: 'chaos-10',
    deck: 'chaos',
    word: 'Santa on a Skateboard',
    emoji: '🛹',
    hint: 'Santa doing a kickflip with his beard flying!',
    aliases: ['skateboarding santa', 'santa skateboarding', 'skater santa'],
  },
  {
    id: 'chaos-11',
    deck: 'chaos',
    word: 'Snowman in a Hot Tub',
    emoji: '🛁',
    hint: 'A very nervous snowman soaking in bubbly steam!',
    aliases: ['snowman hot tub', 'snowman in jacuzzi', 'snowman taking a bath'],
  },
  {
    id: 'chaos-12',
    deck: 'chaos',
    word: 'Surfing Penguin',
    emoji: '🏄',
    hint: 'A cool penguin riding a giant ocean wave!',
    aliases: ['penguin surfing', 'penguin on surfboard', 'surfer penguin'],
  },
  {
    id: 'chaos-13',
    deck: 'chaos',
    word: 'Elf Drinking Espresso',
    emoji: '☕',
    hint: 'A wide-eyed hyper elf chugging giant coffee!',
    aliases: ['elf drinking coffee', 'coffee elf', 'hyper elf', 'caffeinated elf', 'elf with coffee'],
  },
  {
    id: 'chaos-14',
    deck: 'chaos',
    word: 'Yeti Playing Guitar',
    emoji: '🎸',
    hint: 'A giant fluffy snow monster rocking out on stage!',
    aliases: ['abominable snowman guitar', 'bigfoot playing guitar', 'yeti guitar', 'rockstar yeti'],
  },
  {
    id: 'chaos-15',
    deck: 'chaos',
    word: 'Dog Wearing Antlers',
    emoji: '🐶',
    hint: 'A cute pup wearing a reindeer headband!',
    aliases: ['reindeer dog', 'dog with antlers', 'puppy wearing antlers', 'dog antlers'],
  },
  {
    id: 'chaos-16',
    deck: 'chaos',
    word: 'Burnt Christmas Cookies',
    emoji: '🔥',
    hint: 'A smoking baking sheet with blackened cookies!',
    aliases: ['burning cookies', 'burnt cookies', 'smoke alarm cookies', 'burned cookies'],
  },
  {
    id: 'chaos-17',
    deck: 'chaos',
    word: 'Santa Taking a Selfie',
    emoji: '🤳',
    hint: 'Santa holding up a phone doing a peace sign!',
    aliases: ['santa selfie', 'selfie santa', 'santa with phone'],
  },
  {
    id: 'chaos-18',
    deck: 'chaos',
    word: 'Reindeer on Vacation',
    emoji: '🏝️',
    hint: 'A reindeer in sunglasses under a palm tree!',
    aliases: ['reindeer at the beach', 'beach reindeer', 'tropical reindeer', 'reindeer sunglasses'],
  },
  {
    id: 'chaos-19',
    deck: 'chaos',
    word: 'Presents Falling Off Sleigh',
    emoji: '🎁',
    hint: 'Gifts tumbling out the back of a flying sled!',
    aliases: ['gifts falling off sleigh', 'dropping presents', 'santa dropping gifts', 'falling presents'],
  },
  {
    id: 'chaos-20',
    deck: 'chaos',
    word: 'Gingerbread House Collapse',
    emoji: '🏚️',
    hint: 'A crooked frosting house smashing flat!',
    aliases: ['broken gingerbread house', 'crushed gingerbread house', 'falling gingerbread house', 'gingerbread disaster'],
  },
  {
    id: 'chaos-21',
    deck: 'chaos',
    word: 'Sleepy Santa',
    emoji: '😴',
    hint: 'Santa snoring with ZZZs in a big cozy chair!',
    aliases: ['sleeping santa', 'santa napping', 'tired santa', 'santa asleep'],
  },
  {
    id: 'chaos-22',
    deck: 'chaos',
    word: 'Carolers in a Blizzard',
    emoji: '🎶',
    hint: 'Singers holding music books blown sideways by snow!',
    aliases: ['singing in blizzard', 'christmas carolers', 'caroling in snow', 'carolers'],
  },
  {
    id: 'chaos-23',
    deck: 'chaos',
    word: 'Squirrel in the Christmas Tree',
    emoji: '🐿️',
    hint: 'A bushy-tailed critter peeking out of pine branches!',
    aliases: ['squirrel in tree', 'christmas vacation squirrel', 'squirrel stealing ornament'],
  },
  {
    id: 'chaos-24',
    deck: 'chaos',
    word: 'Snowman Holding a Hairdryer',
    emoji: '💨',
    hint: 'A snowman facing its worst enemy—hot air!',
    aliases: ['snowman hairdryer', 'snowman blow dryer', 'snowman with blow dryer'],
  },
  {
    id: 'chaos-25',
    deck: 'chaos',
    word: 'Fruitcake',
    emoji: '🧱',
    hint: 'A brick-heavy holiday loaf nobody wants to eat!',
    aliases: ['fruit cake', 'holiday fruitcake', 'christmas fruitcake'],
  },
  {
    id: 'chaos-26',
    deck: 'chaos',
    word: 'Santa Playing Video Games',
    emoji: '🎮',
    hint: 'Santa on a couch holding a game controller!',
    aliases: ['gamer santa', 'santa gaming', 'santa with controller'],
  },
  {
    id: 'chaos-27',
    deck: 'chaos',
    word: 'Reindeer Driving a Pickup Truck',
    emoji: '🛻',
    hint: 'Antlers sticking out the driver window of a truck!',
    aliases: ['reindeer driving a truck', 'reindeer in a truck', 'reindeer driving', 'reindeer truck'],
  },
  {
    id: 'chaos-28',
    deck: 'chaos',
    word: 'Elf Wrapping a Dog',
    emoji: '🎀',
    hint: 'A confused pup covered in wrapping paper and a bow!',
    aliases: ['wrapped dog', 'dog wrapped as present', 'wrapping a dog', 'present dog'],
  },
  {
    id: 'chaos-29',
    deck: 'chaos',
    word: 'Gingerbread Man Running',
    emoji: '🏃',
    hint: 'A cookie sprinting away with speed lines!',
    aliases: ['running gingerbread man', 'runaway cookie', 'gingerbread running'],
  },
  {
    id: 'chaos-30',
    deck: 'chaos',
    word: 'Snowman Walking a Dog',
    emoji: '🐕',
    hint: 'A snowman holding a leash with a happy pup!',
    aliases: ['snowman with dog', 'snowman and dog', 'frosty walking a dog'],
  },
];

// =========================================================================
// Text Normalization, Fuzzy Matching & Anti-Spoiler Redaction
// =========================================================================
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'is', 'it', 'its', 'that', 'thats',
  'this', 'with', 'of', 'on', 'in', 'at', 'to', 'for', 'and', 'or', 'looks',
  'like', 'maybe', 'guess', 'think', 'could', 'be', 'some', 'very', 'really',
  'big', 'little', 'small', 'cute', 'funny', 'drawing', 'picture', 'sketch',
]);

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingFillers(norm) {
  return norm
    .replace(/^(?:is it |is that |it is |its |that is |thats |looks like |maybe |i think |im guessing |a |an |the )+/i, '')
    .trim();
}

function stemWord(w) {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('es') && !w.endsWith('ees')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function contentTokens(str) {
  const norm = stripLeadingFillers(normalizeText(str));
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w))
    .map((w) => stemWord(w));
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (!la) return lb;
  if (!lb) return la;
  // Optimal String Alignment (Damerau-Levenshtein) so phone-typing letter swaps cost 1!
  const d = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) d[i][0] = i;
  for (let j = 0; j <= lb; j++) d[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }
  return d[la][lb];
}

function scoreCandidate(guessNorm, guessCompact, guessTokens, candidateRaw) {
  const candNorm = stripLeadingFillers(normalizeText(candidateRaw));
  if (!candNorm || !guessNorm) return 0;
  if (guessNorm === candNorm) return 1.0;

  const candCompact = candNorm.replace(/\s+/g, '');
  if (guessCompact === candCompact) return 0.99;

  const candTokens = contentTokens(candidateRaw);
  if (guessTokens.length && candTokens.length && guessTokens.join(' ') === candTokens.join(' ')) {
    return 0.97;
  }

  const maxCompact = Math.max(guessCompact.length, candCompact.length);
  if (maxCompact >= 4) {
    const dist = levenshtein(guessCompact, candCompact);
    const sim = 1 - dist / maxCompact;
    if (maxCompact <= 5 && dist <= 1) {
      if (maxCompact >= 4 && sim >= 0.75) return sim;
    } else if (sim >= 0.78) {
      return sim;
    }
  }

  if (candNorm.length >= 4 && guessNorm.includes(candNorm)) {
    const escaped = candNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|\\s)${escaped}(?:$|\\s|s\\b)`).test(guessNorm)) {
      return 0.93;
    }
  }

  if (!guessTokens.length || !candTokens.length) return 0;

  let matchedCand = 0;
  for (const ct of candTokens) {
    let bestTok = 0;
    for (const gt of guessTokens) {
      if (gt === ct) {
        bestTok = 1;
        break;
      }
      const mLen = Math.max(gt.length, ct.length);
      if (mLen >= 4) {
        const d = levenshtein(gt, ct);
        if (d <= 1 || (mLen >= 7 && d <= 2)) {
          bestTok = Math.max(bestTok, 0.86);
        }
      }
    }
    matchedCand += bestTok;
  }

  const recallCand = matchedCand / candTokens.length;
  const precisionGuess = matchedCand / Math.max(1, guessTokens.length);

  if (candTokens.length === 1) {
    if (matchedCand >= 0.85 && guessTokens.length <= 3) {
      return Math.min(0.94, matchedCand * (precisionGuess >= 0.5 ? 1 : 0.85));
    }
  } else if (recallCand >= 0.74 && matchedCand >= 1.7) {
    return Math.min(0.95, 0.78 + recallCand * 0.16);
  }

  if (matchedCand >= 0.85 && candTokens.length >= 2) {
    return 0.62;
  }
  if (maxCompact >= 5) {
    const sim = 1 - levenshtein(guessCompact, candCompact) / maxCompact;
    if (sim >= 0.62) return sim;
  }

  return 0;
}

function matchSketchGuess(rawGuess, promptObj) {
  if (!rawGuess || !promptObj?.word) {
    return { matched: false, close: false, confidence: 0 };
  }
  const guessNorm = stripLeadingFillers(normalizeText(rawGuess));
  if (!guessNorm || guessNorm.length < 2) {
    return { matched: false, close: false, confidence: 0 };
  }
  const guessCompact = guessNorm.replace(/\s+/g, '');
  const guessTokens = contentTokens(rawGuess);

  const candidates = [promptObj.word, ...(Array.isArray(promptObj.aliases) ? promptObj.aliases : [])];
  let best = 0;
  for (const cand of candidates) {
    const sc = scoreCandidate(guessNorm, guessCompact, guessTokens, cand);
    if (sc > best) best = sc;
  }

  if (best >= 0.78) {
    return { matched: true, close: false, confidence: +best.toFixed(2) };
  }
  if (best >= 0.58) {
    return { matched: false, close: true, confidence: +best.toFixed(2) };
  }
  return { matched: false, close: false, confidence: +best.toFixed(2) };
}

function containsSecretWord(text, promptObj) {
  if (!text || !promptObj?.word) return false;
  if (matchSketchGuess(text, promptObj).matched) return true;
  const norm = normalizeText(text);
  const wordNorm = normalizeText(promptObj.word);
  if (wordNorm.length >= 3 && new RegExp(`\\b${wordNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(norm)) {
    return true;
  }
  const genericWords = new Set([
    'christmas', 'holiday', 'santa', 'winter', 'stuck', 'eating',
    'playing', 'wearing', 'drinking', 'falling', 'running', 'walking',
  ]);
  const tokens = contentTokens(promptObj.word).filter((t) => t.length >= 5 && !genericWords.has(t));
  const textTokens = contentTokens(text);
  for (const t of tokens) {
    if (textTokens.some((tt) => tt === t || (tt.length >= 5 && levenshtein(tt, t) <= 1))) {
      return true;
    }
  }
  return false;
}

function buildWordMask(word) {
  return String(word || '')
    .trim()
    .split(/\s+/)
    .map((part) =>
      part
        .split('')
        .map((ch) => (/[a-zA-Z0-9]/.test(ch) ? '_' : ch))
        .join(' ')
    )
    .join('\u00A0\u00A0\u00A0\u00A0');
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeMode(rawMode) {
  const clean = String(rawMode || '').trim().toLowerCase();
  if (VALID_MODE_IDS.has(clean)) return clean;
  if (clean === 'family-heckler' || clean === 'family' || clean === 'party') return 'all-ages';
  if (clean === 'all') return 'all-ages';
  if (clean === 'coop' || clean === 'family-vs-santa') return 'coop-vs-santa';
  return 'kids';
}

function getModeMeta(modeId) {
  const id = normalizeMode(modeId);
  return GAME_MODES.find((m) => m.id === id) || GAME_MODES[0];
}

function resolveDeckForMode(modeId, explicitDeck = null) {
  const cleanDeck = String(explicitDeck || '').trim().toLowerCase();
  if (cleanDeck === 'kids' || cleanDeck === 'chaos' || cleanDeck === 'all-ages' || cleanDeck === 'custom') {
    return cleanDeck;
  }
  if (cleanDeck === 'all') return 'all-ages';
  return getModeMeta(modeId).defaultDeck;
}

function getPromptsForDeck(deckId = 'kids', excludeIds = new Set(), count = 12) {
  const norm = deckId === 'all' ? 'all-ages' : deckId;
  const deck = ['kids', 'chaos', 'all-ages'].includes(norm) ? norm : 'kids';
  let pool = PROMPTS.filter((p) => (deck === 'all-ages' || p.deck === deck) && !excludeIds.has(p.id));
  if (pool.length < Math.min(count, 4)) {
    pool = PROMPTS.filter((p) => deck === 'all-ages' || p.deck === deck);
  }
  return shuffle(pool).slice(0, count);
}

// =========================================================================
// Gemini Vision Santa AI (Fast, Bounded, Cheap) + Custom Topic Pack Forge
// =========================================================================
const SKETCH_GEMINI_FAST_CHAIN = [
  { model: 'gemini-2.5-flash', thinkingLevel: null, stripSampling: false },
  { model: 'gemini-2.5-flash-lite', thinkingLevel: null, stripSampling: false },
];

const SKETCH_GEMINI_CREATIVE_CHAIN = [
  { model: 'gemini-2.5-flash', thinkingLevel: null, stripSampling: false },
  { model: 'gemini-2.5-flash-lite', thinkingLevel: null, stripSampling: false },
];

let fetchImplOverride = null;
function __setFetchImplForTesting(fn) {
  fetchImplOverride = typeof fn === 'function' ? fn : null;
}
function getFetch() {
  return fetchImplOverride || global.fetch;
}

function extractGeminiText(data) {
  return (data?.candidates?.[0]?.content?.parts || [])
    .filter((p) => p && !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function parseGeminiJson(raw) {
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function buildGenConfig(spec, { maxOutputTokens = 320, responseMimeType = 'application/json', temperature = 0.65 } = {}) {
  const cfg = { maxOutputTokens };
  if (responseMimeType) cfg.responseMimeType = responseMimeType;
  if (spec.thinkingLevel) cfg.thinkingConfig = { thinkingLevel: spec.thinkingLevel };
  if (!spec.stripSampling && typeof temperature === 'number') cfg.temperature = temperature;
  return cfg;
}

const SAFE_SANTA_HECKLES = [
  'Ho Ho Ho! Now THAT belongs right on the North Pole fridge!',
  'Wait a second… is that a pancake wearing mittens?! Keep going!',
  'Picasso is shaking in his snow boots right now!',
  'Ooh, bold brushstrokes! Even Rudolph is squinting at the easel!',
  'Ho Ho Ho! I put my reading glasses on and I am STILL delightfully puzzled!',
  'My elves would hang this masterpiece right over the hot cocoa machine!',
  'Hold the sleigh—that line just changed EVERYTHING! Or did it?!',
  'A true holiday abstract classic! Keep those guesses rolling, family!',
  'Wait… is that Blitzen after three mugs of eggnog?!',
  'Careful now, keep drawing fast—the jingle bell clock is ticking!',
];

const FALLBACK_BEAT_SANTA_QUIPS = [
  'Ho Ho Ho! Let me adjust my spectacles—add a few more holiday details!',
  'Hmm… I see festive lines taking shape! Keep sketching so Santa can see it!',
  'Ooh, brilliant doodles! Family, jump in and help guess this masterpiece!',
];

const FALLBACK_COOP_QUIPS = [
  'Ho Ho Ho! Team Family, guess fast before Santa’s jingle clock catches up!',
  'I’m warming up my North Pole sleigh—can the family solve it before time runs out?!',
  'Ooh, clever lines! Shout your guesses together, Team Family!',
];

function getFallbackSantaQuip(mode = 'all-ages', idx = 0) {
  if (mode === 'beat-santa') {
    return FALLBACK_BEAT_SANTA_QUIPS[idx % FALLBACK_BEAT_SANTA_QUIPS.length];
  }
  if (mode === 'coop-vs-santa') {
    return FALLBACK_COOP_QUIPS[idx % FALLBACK_COOP_QUIPS.length];
  }
  return SAFE_SANTA_HECKLES[idx % SAFE_SANTA_HECKLES.length];
}

/**
 * Live Gemini Vision inspection of a resized (<=512px) drawing snapshot.
 * - beat-santa / coop-vs-santa: Santa genuinely guesses WITHOUT being told the secret word!
 * - kids / chaos / all-ages: Santa playfully heckles/roasts/gives non-spoiler hints!
 */
async function santaInspectDrawingWithGemini({
  imageBase64,
  mimeType = 'image/jpeg',
  mode = 'beat-santa',
  promptObj = null,
  deck = 'kids',
  previousGuesses = [],
  secondsLeft = 45,
  drawerName = 'our artist',
}) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      aiPowered: false,
      guesses: [],
      matched: false,
      commentary: getFallbackSantaQuip(mode, previousGuesses.length),
    };
  }

  const cleanB64 = String(imageBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanB64) {
    throw new Error('No canvas snapshot provided');
  }

  const prevList = (previousGuesses || []).slice(-6).join(', ');
  const isGuessingMode = mode === 'beat-santa' || mode === 'coop-vs-santa';

  const textPrompt = isGuessingMode
    ? [
        `You are jolly, warm, funny Santa Claus playing Holiday Pictionary live!`,
        mode === 'coop-vs-santa'
          ? `${drawerName} is finger-drawing a holiday picture while the family races to guess it before you do (${secondsLeft}s left)!`
          : `${drawerName} is finger-drawing a ${deck === 'chaos' ? 'funny Christmas/holiday mashup or scene' : 'Christmas/winter holiday object or character'} on a phone (${secondsLeft}s left).`,
        prevList ? `Your previous wrong guesses (DO NOT repeat these): ${prevList}.` : '',
        `Look closely at the doodle and make your best genuine guesses!`,
        `Keep your spoken commentary super punchy (1 short warm, funny sentence under 16 words) that includes your top guess out loud.`,
        `Respond ONLY with valid JSON: {"guesses": ["best 1-4 word guess", "second guess"], "commentary": "Ho Ho Ho! ..."}`,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `You are hilarious, warm-hearted Santa Claus watching ${drawerName} draw "${promptObj?.word || 'a holiday surprise'}" in Family Pictionary (${secondsLeft}s left).`,
        `CRITICAL RULE: NEVER say the secret answer ("${promptObj?.word || ''}") or any main word from it! Zero spoilers!`,
        secondsLeft <= 22
          ? `Time is getting low! Give ONE tiny playful, cheeky hint about the vibe or shape WITHOUT using any word from the answer.`
          : `Shout ONE funny wrong guess OR playful warm roast of the finger-drawing (like a jolly holiday party host).`,
        prevList ? `Avoid repeating these earlier lines: ${prevList}.` : '',
        `Keep it under 16 words, family-friendly, punchy for voice playback.`,
        `Respond ONLY with valid JSON: {"commentary": "Ho Ho Ho! ...", "fakeGuess": "optional silly wrong guess"}`,
      ]
        .filter(Boolean)
        .join('\n');

  const fetchFn = getFetch();
  let hadUncertainAttempt = false;
  let lastErr = '';

  for (const spec of SKETCH_GEMINI_FAST_CHAIN) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: textPrompt },
                  { inlineData: { mimeType, data: cleanB64 } },
                ],
              },
            ],
            generationConfig: buildGenConfig(spec, {
              maxOutputTokens: 280,
              responseMimeType: 'application/json',
              temperature: isGuessingMode ? 0.55 : 0.9,
            }),
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) hadUncertainAttempt = true;
        lastErr = `Gemini Vision HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      const raw = extractGeminiText(data);
      const parsed = parseGeminiJson(raw);

      if (isGuessingMode) {
        const guesses = Array.isArray(parsed?.guesses)
          ? parsed.guesses.map((g) => String(g || '').trim().slice(0, 48)).filter(Boolean).slice(0, 3)
          : [];
        let commentary = String(parsed?.commentary || '').trim().slice(0, 170);
        if (!commentary && guesses.length) {
          commentary = `Ho Ho Ho! Wait a second—is that ${guesses[0]}?!`;
        }
        if (!commentary) continue;

        let matched = false;
        let matchedText = null;
        if (promptObj) {
          for (const g of guesses) {
            if (matchSketchGuess(g, promptObj).matched) {
              matched = true;
              matchedText = g;
              break;
            }
          }
          if (!matched && matchSketchGuess(commentary, promptObj).matched) {
            matched = true;
            matchedText = promptObj.word;
          }
        }
        return {
          aiPowered: true,
          model: spec.model,
          guesses,
          matched,
          matchedText,
          commentary,
        };
      }

      let commentary = String(parsed?.commentary || '').trim().slice(0, 170);
      const fakeGuess = String(parsed?.fakeGuess || '').trim().slice(0, 48);
      if (!commentary) continue;

      if (promptObj && containsSecretWord(commentary, promptObj)) {
        commentary = SAFE_SANTA_HECKLES[Math.floor(Math.random() * SAFE_SANTA_HECKLES.length)];
      }
      const safeFake = fakeGuess && (!promptObj || !containsSecretWord(fakeGuess, promptObj)) ? fakeGuess : '';
      return {
        aiPowered: true,
        model: spec.model,
        guesses: safeFake ? [safeFake] : [],
        matched: false,
        commentary,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError' || /abort|timeout|network|socket/i.test(String(err?.message || ''))) {
        hadUncertainAttempt = true;
      }
      lastErr = err?.message || 'Vision call failed';
      continue;
    }
  }

  return {
    aiPowered: false,
    hadUncertainAttempt,
    error: lastErr || null,
    guesses: [],
    matched: false,
    commentary: getFallbackSantaQuip(mode, previousGuesses.length),
  };
}

/**
 * Custom AI Topic Deck Generator (explicit Host tap only; $0.01/pack via sketchPrompts).
 */
async function generateCustomSketchPromptsWithAI({ topic, deck = 'kids' }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is needed to generate Custom AI Pictionary topics!');
    err.status = 400;
    throw err;
  }

  const cleanTopic = String(topic || '').trim().slice(0, 100);
  if (!cleanTopic) {
    const err = new Error('Enter a topic first (e.g. "Our Pets", "Winter Sports", "Nashville")!');
    err.status = 400;
    throw err;
  }

  const styleHint =
    deck === 'chaos'
      ? 'funny, playful 2–4 word visual mashups & scenes great for families and teens'
      : 'simple, unmistakable 1–3 word visual objects/characters easy for kids ages 6–8 to draw with a finger';

  const prompt = [
    `Create 8 awesome, easy-to-sketch Holiday Pictionary prompts about: "${cleanTopic}".`,
    `Style: ${styleHint}. Family-friendly and concrete (must be visually drawable in 60 seconds!).`,
    `Return ONLY valid JSON matching this schema:`,
    `{`,
    `  "packTitle": "Short festive pack title (under 36 chars)",`,
    `  "prompts": [`,
    `    { "word": "Snowman", "emoji": "⛄", "hint": "Short drawing tip under 50 chars", "aliases": ["synonym1", "synonym2"] }`,
    `  ]`,
    `}`,
    `Rules:`,
    `- Exactly 8 distinct drawable prompts.`,
    `- Include 2-4 realistic short aliases/synonyms per prompt for fuzzy guess matching.`,
  ].join('\n');

  const fetchFn = getFetch();
  let parsed = null;
  let lastStatus = 0;
  let hadUncertainAttempt = false;

  for (const spec of SKETCH_GEMINI_CREATIVE_CHAIN) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: buildGenConfig(spec, {
              maxOutputTokens: 1536,
              responseMimeType: 'application/json',
              temperature: 0.85,
            }),
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        lastStatus = res.status;
        if (res.status >= 500 || res.status === 429) hadUncertainAttempt = true;
        continue;
      }
      const data = await res.json();
      const raw = extractGeminiText(data);
      const candidate = parseGeminiJson(raw);
      if (Array.isArray(candidate?.prompts) && candidate.prompts.length >= 3) {
        parsed = candidate;
        break;
      }
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError' || /abort|timeout|network|socket/i.test(String(err?.message || ''))) {
        hadUncertainAttempt = true;
      }
      continue;
    }
  }

  if (!parsed) {
    const fail = new Error(
      lastStatus
        ? `Gemini AI topic generator failed (${lastStatus})`
        : 'AI returned an incomplete Pictionary pack — try again!'
    );
    fail.status = lastStatus || 502;
    fail.hadUncertainAttempt = hadUncertainAttempt;
    throw fail;
  }

  const stamp = Date.now().toString(36);
  const prompts = parsed.prompts
    .slice(0, 8)
    .map((p, idx) => ({
      id: `ai-sk-${stamp}-${idx}`,
      deck: 'custom',
      word: String(p.word || '').trim().slice(0, 42),
      emoji: String(p.emoji || '✨').trim().slice(0, 4) || '✨',
      hint: String(p.hint || '').trim().slice(0, 72),
      aliases: Array.isArray(p.aliases)
        ? p.aliases.map((a) => String(a || '').trim().toLowerCase()).filter(Boolean).slice(0, 6)
        : [],
      aiGenerated: true,
    }))
    .filter((p) => p.word.length >= 2);

  if (!prompts.length) {
    const err = new Error('Could not build drawable prompts for that topic — try another!');
    err.status = 502;
    throw err;
  }

  return {
    packTitle: String(parsed.packTitle || cleanTopic).trim().slice(0, 42),
    topic: cleanTopic,
    prompts,
  };
}

module.exports = {
  GAME_MODES,
  VALID_MODE_IDS,
  DECKS,
  PROMPTS,
  normalizeMode,
  getModeMeta,
  resolveDeckForMode,
  normalizeText,
  matchSketchGuess,
  matchPictionaryGuess: matchSketchGuess,
  containsSecretWord,
  buildWordMask,
  getPromptsForDeck,
  getFallbackSantaQuip,
  santaInspectDrawingWithGemini,
  generateCustomSketchPromptsWithAI,
  __setFetchImplForTesting,
};
