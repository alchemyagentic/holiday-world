// North Pole Nashville Holiday Feud — Teen & Adult Survey Question Bank
// 60 curated main-round questions across 5 categories + 25 Fast Money questions
// + Smart fuzzy/synonym matching + optional Gemini AI Answer Judge & Custom Question Forge

const CATEGORIES = [
  { id: 'all', name: 'Party Shuffle', emoji: '🎲', desc: 'Wild mix of every topic!' },
  { id: 'christmas', name: 'Holiday Chaos', emoji: '🎄', desc: 'Christmas movies, family drama & gifting' },
  { id: 'pop-culture', name: 'Pop Culture', emoji: '🎬', desc: 'Music, TikTok, TV, movies & group chats' },
  { id: 'nashville', name: 'Nashville', emoji: '🎸', desc: 'Broadway, hot chicken, Opry & Music City' },
  { id: 'sports', name: 'Sports', emoji: '🏈', desc: 'NFL, SEC, tailgates, refs & GOATs' },
  { id: 'modern-life', name: 'Hot Takes', emoji: '🔥', desc: 'Red flags, excuses, travel & real life' },
];

const MAIN_QUESTIONS = [
  // =========================================================================
  // 1. HOLIDAY CHAOS (Christmas & Holidays — Teen & Adult)
  // =========================================================================
  {
    id: 'xmas-01',
    category: 'christmas',
    prompt: 'Name a Christmas movie people quote way too much every December.',
    hostQuip: 'If nobody says Buddy the Elf in 3 seconds, we cancel Christmas.',
    answers: [
      { text: 'Elf', points: 32, aliases: ['buddy the elf', 'will ferrell', 'smiling is my favorite'] },
      { text: 'Home Alone', points: 24, aliases: ['kevin', 'wet bandits', 'ya filthy animal', 'home alone 2'] },
      { text: 'National Lampoon’s Christmas Vacation', points: 16, aliases: ['christmas vacation', 'clark griswold', 'griswolds', 'cousin eddie'] },
      { text: 'How the Grinch Stole Christmas', points: 12, aliases: ['the grinch', 'grinch', 'jim carrey grinch'] },
      { text: 'A Christmas Story', points: 8, aliases: ['ralphie', 'red ryder', 'shoot your eye out', 'leg lamp'] },
      { text: 'Die Hard', points: 5, aliases: ['john mcclane', 'bruce willis', 'yippee ki yay'] },
      { text: 'The Polar Express', points: 3, aliases: ['polar express', 'hot chocolate'] },
    ],
  },
  {
    id: 'xmas-02',
    category: 'christmas',
    prompt: 'Name a gift people almost definitely re-gift to someone else.',
    hostQuip: 'Don’t look at your aunt when you answer this one.',
    answers: [
      { text: 'Scented Candle', points: 29, aliases: ['candle', 'candles', 'bath and body works'] },
      { text: 'Bottle of Wine / Alcohol', points: 22, aliases: ['wine', 'booze', 'alcohol', 'liquor', 'champagne', 'bourbon'] },
      { text: 'Gift Card', points: 17, aliases: ['gift cards', 'starbucks card', 'visa card'] },
      { text: 'Coffee Mug', points: 13, aliases: ['mug', 'mugs', 'tumbler', 'stanley cup'] },
      { text: 'Lotion / Bath Set', points: 9, aliases: ['lotion', 'soap', 'bath bomb', 'body wash', 'perfume', 'cologne'] },
      { text: 'Fruitcake / Candy Tin', points: 6, aliases: ['fruitcake', 'chocolate', 'popcorn tin', 'cookies', 'candy'] },
      { text: 'Socks / Ugly Sweater', points: 4, aliases: ['socks', 'sweater', 'ugly sweater', 'scarf', 'gloves'] },
    ],
  },
  {
    id: 'xmas-03',
    category: 'christmas',
    prompt: 'Name a Christmas song everyone is secretly tired of hearing by December 15.',
    hostQuip: 'She starts defrosting on November 1st every single year.',
    answers: [
      { text: 'All I Want for Christmas Is You', points: 38, aliases: ['mariah carey', 'mariah', 'all i want for christmas'] },
      { text: 'Last Christmas', points: 19, aliases: ['wham', 'george michael', 'whamageddon'] },
      { text: 'Santa Baby', points: 13, aliases: ['eartha kitt', 'madonna'] },
      { text: 'The 12 Days of Christmas', points: 11, aliases: ['12 days', 'twelve days', 'partridge in a pear tree'] },
      { text: 'Jingle Bells', points: 8, aliases: ['jingle bell rock', 'jingle'] },
      { text: 'Grandma Got Run Over by a Reindeer', points: 6, aliases: ['grandma got run over', 'reindeer'] },
      { text: 'Wonderful Christmastime', points: 5, aliases: ['paul mccartney', 'simply having'] },
    ],
  },
  {
    id: 'xmas-04',
    category: 'christmas',
    prompt: 'Name something someone says right before a Christmas dinner gets awkward.',
    hostQuip: 'Pass the mashed potatoes and change the subject fast!',
    answers: [
      { text: 'Politics / Who did you vote for?', points: 34, aliases: ['politics', 'election', 'news', 'president', 'political'] },
      { text: 'Are you still single? / Dating life', points: 23, aliases: ['boyfriend', 'girlfriend', 'single', 'dating', 'married', 'kids', 'when are you getting married'] },
      { text: 'What are you doing with your life / job?', points: 16, aliases: ['job', 'career', 'college', 'major', 'grades', 'money', 'salary'] },
      { text: 'Comments on weight / appearance', points: 11, aliases: ['weight', 'look different', 'diet', 'hair', 'tattoo', 'piercing'] },
      { text: 'Old family drama / grudges', points: 9, aliases: ['drama', 'ex', 'past', 'argument', 'money owed'] },
      { text: 'This food tastes a little dry…', points: 7, aliases: ['food', 'cooking', 'turkey dry', 'burnt'] },
    ],
  },
  {
    id: 'xmas-05',
    category: 'christmas',
    prompt: 'Name a classic last-minute Christmas Eve gift panic move.',
    hostQuip: 'Walgreens on December 24th is basically a warzone.',
    answers: [
      { text: 'Gift Card / Cash in an Envelope', points: 36, aliases: ['gift card', 'cash', 'money', 'venmo', 'zelle', 'envelope'] },
      { text: 'Print out an Amazon / Order Receipt', points: 22, aliases: ['amazon', 'shipping', 'picture of the gift', 'on the way', 'receipt', 'delayed'] },
      { text: 'Gas Station / Drugstore Run', points: 16, aliases: ['walgreens', 'cvs', 'gas station', 'target', 'walmart', 'convenience store'] },
      { text: 'Scratch-Off Lottery Tickets', points: 11, aliases: ['lottery', 'scratch offs', 'lotto'] },
      { text: 'Handmade IOU / Coupon', points: 8, aliases: ['iou', 'coupon', 'homemade', 'card'] },
      { text: 'Bottle of Wine from the Pantry', points: 7, aliases: ['wine', 'liquor', 'regift', 'alcohol'] },
    ],
  },
  {
    id: 'xmas-06',
    category: 'christmas',
    prompt: 'Name something teens or adults secretly hope is in their stocking.',
    hostQuip: 'Way better than an orange and a toothbrush.',
    answers: [
      { text: 'Cash / Gift Cards', points: 33, aliases: ['money', 'cash', 'gift card', 'gift cards', 'bills'] },
      { text: 'Candy / Chocolate', points: 21, aliases: ['candy', 'chocolate', 'reeses', 'terrys chocolate orange', 'sweets'] },
      { text: 'Scratch-Off Lottery Tickets', points: 15, aliases: ['lottery', 'scratch off', 'scratchers'] },
      { text: 'Tech / AirPods / Phone Charger', points: 12, aliases: ['airpods', 'charger', 'tech', 'headphones', 'earbuds', 'portable charger'] },
      { text: 'Lip Balm / Skincare / Fragrance', points: 10, aliases: ['chapstick', 'lip gloss', 'skincare', 'makeup', 'perfume', 'cologne', 'sephora'] },
      { text: 'Cozy Socks', points: 9, aliases: ['socks', 'fuzzy socks', 'bombas'] },
    ],
  },
  {
    id: 'xmas-07',
    category: 'christmas',
    prompt: 'Name a New Year’s resolution people break before January 15.',
    hostQuip: 'Gym parking lots are empty again by Martin Luther King Day.',
    answers: [
      { text: 'Go to the Gym / Work Out', points: 35, aliases: ['gym', 'workout', 'exercise', 'run', 'fitness', 'get in shape'] },
      { text: 'Eat Healthy / Diet', points: 24, aliases: ['diet', 'eat healthy', 'lose weight', 'no sugar', 'no fast food', 'cook more'] },
      { text: 'Save Money / Spend Less', points: 16, aliases: ['save money', 'budget', 'stop shopping', 'spend less'] },
      { text: 'Less Screen Time / Social Media', points: 11, aliases: ['phone', 'screen time', 'tiktok', 'social media', 'scrolling'] },
      { text: 'Dry January / Quit Drinking', points: 8, aliases: ['dry january', 'stop drinking', 'no alcohol', 'quit vaping'] },
      { text: 'Go to Bed Earlier / Wake Up Early', points: 6, aliases: ['sleep', 'wake up early', 'bedtime', 'read more'] },
    ],
  },
  {
    id: 'xmas-08',
    category: 'christmas',
    prompt: 'Name something that always goes wrong when putting up Christmas decorations.',
    hostQuip: 'Half the strand works. The other half is pure evil.',
    answers: [
      { text: 'Tangled / Dead String Lights', points: 39, aliases: ['lights', 'tangled lights', 'burnt out', 'christmas lights', 'bulbs'] },
      { text: 'Broken Ornaments', points: 20, aliases: ['ornament', 'broken ornament', 'shattered', 'dropped'] },
      { text: 'Crooked / Falling Christmas Tree', points: 15, aliases: ['tree falls', 'crooked tree', 'tree stand', 'pine needles'] },
      { text: 'Pet / Cat Attacks the Tree', points: 12, aliases: ['cat', 'dog', 'pet', 'knocked over by dog'] },
      { text: 'Falling Off the Ladder', points: 8, aliases: ['ladder', 'roof', 'falling', 'clark griswold'] },
      { text: 'Tripping the Breaker / Extension Cords', points: 6, aliases: ['power out', 'breaker', 'fuse', 'extension cord', 'outlet'] },
    ],
  },
  {
    id: 'xmas-09',
    category: 'christmas',
    prompt: 'Name a food or drink people ONLY consume during the holidays.',
    hostQuip: 'Nobody craves eggnog in July. Nobody.',
    answers: [
      { text: 'Eggnog', points: 37, aliases: ['nog', 'spiked eggnog'] },
      { text: 'Gingerbread', points: 18, aliases: ['gingerbread cookies', 'gingerbread house'] },
      { text: 'Candy Canes / Peppermint Bark', points: 16, aliases: ['candy cane', 'peppermint', 'peppermint bark', 'peppermint mocha'] },
      { text: 'Fruitcake', points: 12, aliases: ['fruit cake'] },
      { text: 'Cranberry Sauce', points: 9, aliases: ['cranberries', 'canned cranberry'] },
      { text: 'Glazed Ham / Roast Beef / Prime Rib', points: 8, aliases: ['ham', 'prime rib', 'christmas ham', 'mulled wine', 'wassail', 'hot buttered rum'] },
    ],
  },
  {
    id: 'xmas-10',
    category: 'christmas',
    prompt: 'Name something you see in almost every Hallmark Christmas movie.',
    hostQuip: 'Big-city marketing executive meets flannel-wearing Christmas tree farmer…',
    answers: [
      { text: 'Big-City Girl Moves to a Small Town', points: 29, aliases: ['small town', 'big city', 'hometown', 'workaholic', 'ceo'] },
      { text: 'Fake Snow / Magical Snowfall', points: 20, aliases: ['snow', 'snowing', 'white christmas', 'snowed in'] },
      { text: 'Red / Plaid Flannel & Cozy Sweaters', points: 16, aliases: ['flannel', 'plaid', 'scarf', 'red coat', 'sweaters'] },
      { text: 'Hot Cocoa / Baking Contest', points: 13, aliases: ['hot chocolate', 'cocoa', 'bakery', 'cookies', 'coffee shop'] },
      { text: 'Saving the Family Inn / Tree Farm', points: 12, aliases: ['tree farm', 'inn', 'family business', 'festival', 'save the town'] },
      { text: 'Kiss Under the Mistletoe / Tree Lighting', points: 10, aliases: ['kiss', 'mistletoe', 'tree lighting', 'falling in love', 'rich fiance'] },
    ],
  },
  {
    id: 'xmas-11',
    category: 'christmas',
    prompt: 'Name a reason someone pretends to love a gift they actually hate.',
    hostQuip: '“Oh WOW… you really shouldn’t have!”',
    answers: [
      { text: 'Don’t Want to Hurt Their Feelings', points: 36, aliases: ['polite', 'be nice', 'hurt feelings', 'feel bad', 'manners'] },
      { text: 'Grandma / Mom / Relative Made or Bought It', points: 23, aliases: ['grandma', 'mom', 'family', 'homemade', 'relative'] },
      { text: 'Everyone Is Watching / Taking Video', points: 16, aliases: ['everyone watching', 'camera', 'video', 'awkward'] },
      { text: 'Planning to Return / Exchange It Later', points: 13, aliases: ['return', 'gift receipt', 'exchange', 'store credit'] },
      { text: 'They Tried Really Hard / Thought That Counts', points: 12, aliases: ['thought that counts', 'effort', 'excited'] },
    ],
  },
  {
    id: 'xmas-12',
    category: 'christmas',
    prompt: 'Name a hilarious White Elephant / Secret Santa gift everyone fights over.',
    hostQuip: 'This is where friendships get tested.',
    answers: [
      { text: 'Alcohol / Tequila / Bourbon', points: 28, aliases: ['booze', 'wine', 'liquor', 'bourbon', 'tequila', 'fireball', 'whiskey'] },
      { text: 'Scratch-Off Lottery Tickets', points: 21, aliases: ['lottery', 'scratch offs', 'lotto'] },
      { text: 'Stanley Cup / Yeti / Tumbler', points: 17, aliases: ['stanley', 'yeti', 'mug', 'water bottle', 'cup'] },
      { text: 'Cozy Blanket / Hoodie Blanket', points: 13, aliases: ['blanket', 'comfy', 'oodie', 'heated blanket', 'throw'] },
      { text: 'Gift Card / Cold Hard Cash', points: 12, aliases: ['gift card', 'cash', 'money', 'amazon'] },
      { text: 'Weird Kitchen Gadget / Waffle Maker', points: 9, aliases: ['waffle maker', 'air fryer', 'gadget', 'lego', 'board game', 'speaker'] },
    ],
  },
  {
    id: 'xmas-13',
    category: 'christmas',
    prompt: 'Name a classic Hoboken / NYC across-the-Hudson Christmas tradition.',
    hostQuip: 'Grab a cannoli on Washington Street and look across the river!',
    answers: [
      { text: 'Rockefeller Center Christmas Tree', points: 34, aliases: ['rockefeller', 'rockefeller tree', 'the tree', '30 rock'] },
      { text: 'Ice Skating (Rockefeller / Bryant Park)', points: 20, aliases: ['ice skating', 'skating', 'bryant park', 'central park'] },
      { text: 'Radio City Rockettes', points: 16, aliases: ['rockettes', 'radio city', 'christmas spectacular'] },
      { text: 'Fifth Avenue Holiday Windows / Dyker Heights Lights', points: 12, aliases: ['fifth avenue', 'saks', 'macys', 'window displays', 'dyker heights', 'lights'] },
      { text: 'Carlo’s Bakery / Washington St. Bakery & Hot Cocoa', points: 10, aliases: ['carlos bakery', 'cake boss', 'cannoli', 'washington street', 'hoboken', 'bakery'] },
      { text: 'Holiday Markets / SantaCon / Ferry Skyline Views', points: 8, aliases: ['winter village', 'santacon', 'holiday market', 'union square', 'skyline', 'path train'] },
    ],
  },

  // =========================================================================
  // 2. POP CULTURE & INTERNET (Music, TV, Movies, Social Media)
  // =========================================================================
  {
    id: 'pop-01',
    category: 'pop-culture',
    prompt: 'Name an artist whose fans will defend them to the death online.',
    hostQuip: 'Careful now, the comment section is watching.',
    answers: [
      { text: 'Taylor Swift', points: 38, aliases: ['swifties', 't swift', 'taylor'] },
      { text: 'Beyoncé', points: 21, aliases: ['beyhive', 'beyonce', 'queen bey'] },
      { text: 'BTS / K-Pop', points: 14, aliases: ['bts', 'army', 'kpop', 'blackpink'] },
      { text: 'Morgan Wallen', points: 10, aliases: ['wallen'] },
      { text: 'Drake / Kendrick Lamar', points: 9, aliases: ['drake', 'kendrick', 'kanye', 'ye', 'nicki minaj', 'barbz'] },
      { text: 'Harry Styles / Olivia Rodrigo / Sabrina Carpenter', points: 8, aliases: ['harry styles', 'sabrina carpenter', 'billie eilish', 'olivia rodrigo', 'ariana grande', 'lady gaga'] },
    ],
  },
  {
    id: 'pop-02',
    category: 'pop-culture',
    prompt: 'Name a TV show people claim is the greatest of all time.',
    hostQuip: 'Somebody in this room is about to start a 20-minute debate.',
    answers: [
      { text: 'The Office', points: 26, aliases: ['office', 'michael scott', 'dunder mifflin'] },
      { text: 'Breaking Bad', points: 22, aliases: ['walter white', 'heisenberg', 'better call saul'] },
      { text: 'Friends', points: 18, aliases: ['rachel', 'ross', 'central perk'] },
      { text: 'Stranger Things', points: 13, aliases: ['upside down', 'hawkins', 'eleven'] },
      { text: 'Game of Thrones', points: 11, aliases: ['got', 'thrones'] },
      { text: 'Seinfeld / The Sopranos', points: 10, aliases: ['seinfeld', 'sopranos', 'yellowstone', 'ted lasso', 'greys anatomy', 'outer banks'] },
    ],
  },
  {
    id: 'pop-03',
    category: 'pop-culture',
    prompt: 'Name a fast-food spot people have ridiculously strong opinions about.',
    hostQuip: 'Do NOT mess with the sauce packets.',
    answers: [
      { text: 'Chick-fil-A', points: 31, aliases: ['chick fil a', 'cfa', 'chickfila', 'waffle fries'] },
      { text: 'McDonald’s', points: 20, aliases: ['mcdonalds', 'mickey ds', 'big mac'] },
      { text: 'Raising Cane’s / Zaxby’s', points: 15, aliases: ['canes', 'raising canes', 'zaxbys', 'popeyes', 'bojangles'] },
      { text: 'In-N-Out / Whataburger', points: 14, aliases: ['in n out', 'whataburger', 'five guys', 'culvers', 'shake shack'] },
      { text: 'Taco Bell', points: 11, aliases: ['tbell', 'baja blast'] },
      { text: 'Chipotle / Cook Out', points: 9, aliases: ['chipotle', 'cook out', 'cookout', 'wendys', 'sonic'] },
    ],
  },
  {
    id: 'pop-04',
    category: 'pop-culture',
    prompt: 'Name a song that makes the ENTIRE party sing along the second it plays.',
    hostQuip: 'Bonus points if someone plays air guitar right now.',
    answers: [
      { text: 'Mr. Brightside', points: 28, aliases: ['killers', 'brightside', 'coming out of my cage'] },
      { text: 'Sweet Caroline', points: 22, aliases: ['neil diamond', 'ba ba ba', 'so good'] },
      { text: 'Don’t Stop Believin’', points: 17, aliases: ['journey', 'dont stop believing'] },
      { text: 'Bohemian Rhapsody', points: 13, aliases: ['queen', 'mama'] },
      { text: 'Friends in Low Places / Wagon Wheel', points: 11, aliases: ['garth brooks', 'wagon wheel', 'darius rucker', 'country roads', 'jolene'] },
      { text: 'Party in the U.S.A. / Love Story', points: 9, aliases: ['miley cyrus', 'party in the usa', 'love story', 'shake it off', 'ymca', 'living on a prayer'] },
    ],
  },
  {
    id: 'pop-05',
    category: 'pop-culture',
    prompt: 'Name something you immediately regret seeing on your phone’s Screen Time or Spotify Wrapped.',
    hostQuip: '6 hours a day on TikTok is a cry for help.',
    answers: [
      { text: 'Hours Spent on TikTok / Instagram Reels', points: 34, aliases: ['tiktok', 'instagram', 'reels', 'social media', 'scrolling', 'youtube'] },
      { text: 'Guilty-Pleasure Top Song / Artist', points: 24, aliases: ['guilty pleasure', 'embarrassing song', 'top artist', 'kids songs', 'taylor swift'] },
      { text: 'Total Daily Hours on Phone', points: 18, aliases: ['total hours', 'average hours', 'pickups', 'too many hours'] },
      { text: 'Sad / Breakup Listening Phase', points: 12, aliases: ['sad music', 'breakup', 'crying', 'listening age'] },
      { text: 'Sleep / White Noise / Rain Sounds as #1', points: 12, aliases: ['white noise', 'rain sounds', 'podcast', 'lofi', 'sleep sounds'] },
    ],
  },
  {
    id: 'pop-06',
    category: 'pop-culture',
    prompt: 'Name a video game that destroys friendships in the living room.',
    hostQuip: 'Blue shells should be illegal under international law.',
    answers: [
      { text: 'Mario Kart', points: 36, aliases: ['blue shell', 'rainbow road', 'mario'] },
      { text: 'Super Smash Bros.', points: 18, aliases: ['smash', 'smash bros'] },
      { text: 'Fortnite / Call of Duty', points: 15, aliases: ['fortnite', 'cod', 'call of duty', 'warzone'] },
      { text: 'Madden / NBA 2K / EA College Football', points: 13, aliases: ['madden', '2k', 'nba 2k', 'fifa', 'fc', 'ncaa', 'college football'] },
      { text: 'Mario Party / Overcooked', points: 10, aliases: ['mario party', 'overcooked', 'uno', 'monopoly'] },
      { text: 'Among Us / Roblox / Minecraft', points: 8, aliases: ['among us', 'minecraft', 'roblox', 'gta', 'wii sports'] },
    ],
  },
  {
    id: 'pop-07',
    category: 'pop-culture',
    prompt: 'Name a streaming-night problem every group spends 40 minutes arguing about.',
    hostQuip: 'By the time we pick a movie, the food is cold.',
    answers: [
      { text: 'Nobody Can Pick What to Watch', points: 38, aliases: ['picking a movie', 'scrolling', 'choosing', 'cant decide', 'what to watch'] },
      { text: 'Forgetting the Password / Account Sharing', points: 20, aliases: ['password', 'login', 'netflix kicked us off', 'account', 'household'] },
      { text: 'Subtitles On or Off', points: 15, aliases: ['subtitles', 'captions'] },
      { text: 'Someone Already Saw It / Spoils It', points: 12, aliases: ['already seen it', 'spoilers', 'watched ahead'] },
      { text: 'Someone Falls Asleep in 10 Minutes', points: 9, aliases: ['falls asleep', 'sleeping', 'on their phone'] },
      { text: 'Ads / Buffering / Which App Has It', points: 6, aliases: ['ads', 'commercials', 'buffering', 'wifi', 'rent it'] },
    ],
  },
  {
    id: 'pop-08',
    category: 'pop-culture',
    prompt: 'Name a movie franchise people have seen at least 5 movies from.',
    hostQuip: 'If you say Fast & Furious, remember — it’s all about Family.',
    answers: [
      { text: 'Marvel / Avengers', points: 31, aliases: ['marvel', 'mcu', 'avengers', 'spiderman', 'spider-man'] },
      { text: 'Star Wars', points: 24, aliases: ['jedi', 'skywalker', 'darth vader'] },
      { text: 'Harry Potter', points: 19, aliases: ['hogwarts', 'potter'] },
      { text: 'Fast & Furious', points: 11, aliases: ['fast and furious', 'vin diesel'] },
      { text: 'Toy Story / Pixar / Disney', points: 8, aliases: ['toy story', 'shrek', 'jurassic park', 'jurassic world'] },
      { text: 'James Bond / Mission: Impossible / Batman', points: 7, aliases: ['batman', 'james bond', '007', 'mission impossible', 'lord of the rings', 'hunger games'] },
    ],
  },
  {
    id: 'pop-09',
    category: 'pop-culture',
    prompt: 'Name something annoying people do in a group chat.',
    hostQuip: 'Mute notifications is self-care.',
    answers: [
      { text: 'Leave Everyone on Read / Never Reply', points: 27, aliases: ['left on read', 'ghosting', 'no reply', 'ignore', 'lurking'] },
      { text: 'Send 15 Texts in a Row Instead of 1', points: 22, aliases: ['double text', 'spam', 'blowing up phone', 'one word texts', 'too many texts'] },
      { text: 'Text at 2 AM / Non-Stop Notifications', points: 17, aliases: ['late night', 'midnight', 'too early', 'notifications'] },
      { text: 'Have a 1-on-1 Side Conversation', points: 14, aliases: ['side convo', 'two people talking', 'private convo'] },
      { text: 'Green Bubble / Ruining the Reactions', points: 11, aliases: ['android', 'green text', 'green bubble', 'liked an image'] },
      { text: 'Send Unfunny Memes / TikToks Nobody Watches', points: 9, aliases: ['tiktoks', 'reels', 'memes', 'links'] },
    ],
  },
  {
    id: 'pop-10',
    category: 'pop-culture',
    prompt: 'Name an iconic movie villain everyone secretly kinda likes.',
    hostQuip: 'Sometimes the bad guy just has better outfits.',
    answers: [
      { text: 'Darth Vader', points: 27, aliases: ['vader', 'anakin', 'star wars'] },
      { text: 'The Joker', points: 23, aliases: ['joker', 'heath ledger'] },
      { text: 'The Grinch', points: 18, aliases: ['grinch'] },
      { text: 'Loki / Thanos', points: 13, aliases: ['loki', 'thanos', 'marvel'] },
      { text: 'Maleficent / Scar / Ursula', points: 10, aliases: ['scar', 'ursula', 'maleficent', 'cruella', 'hades', 'gaston'] },
      { text: 'Draco Malfoy / Voldemort / Regina George', points: 9, aliases: ['regina george', 'draco', 'malfoy', 'voldemort', 'gru', 'megamind'] },
    ],
  },
  {
    id: 'pop-11',
    category: 'pop-culture',
    prompt: 'Name a TikTok or Instagram trend everyone tried at least once.',
    hostQuip: 'No judgment if you still have drafts saved.',
    answers: [
      { text: 'Dance Challenges', points: 33, aliases: ['dancing', 'tiktok dance', 'renegade', 'choreography'] },
      { text: 'Viral Recipes / Baked Feta / Dalgona Coffee', points: 21, aliases: ['recipe', 'cooking', 'feta pasta', 'whipped coffee', 'dubai chocolate', 'cucumber salad'] },
      { text: 'Get Ready With Me (GRWM) / Outfit Check', points: 16, aliases: ['grwm', 'ootd', 'outfit', 'fit check'] },
      { text: 'Pranks / Jump Scares on Family', points: 12, aliases: ['prank', 'pranks', 'water bottle', 'egg crack'] },
      { text: 'AI Filters / Aging / Cartoon Filter', points: 10, aliases: ['filter', 'filters', 'ai filter', 'aging filter'] },
      { text: 'Ice Bucket / Bottle Flip / Lip Sync', points: 8, aliases: ['ice bucket', 'bottle flip', 'lip sync', 'duet', 'unboxing'] },
    ],
  },
  {
    id: 'pop-12',
    category: 'pop-culture',
    prompt: 'Name a celebrity you’d actually want to invite to Christmas dinner.',
    hostQuip: 'Extra chair at the holiday table is wide open!',
    answers: [
      { text: 'Dolly Parton', points: 27, aliases: ['dolly'] },
      { text: 'Taylor Swift', points: 21, aliases: ['taylor'] },
      { text: 'Ryan Reynolds / Kevin Hart', points: 16, aliases: ['ryan reynolds', 'kevin hart', 'will ferrell', 'jack black', 'adam sandler'] },
      { text: 'The Rock (Dwayne Johnson)', points: 13, aliases: ['the rock', 'dwayne johnson', 'snoop dogg'] },
      { text: 'Tom Hanks / Keanu Reeves', points: 12, aliases: ['tom hanks', 'keanu reeves', 'morgan freeman', 'matthew mcconaughey'] },
      { text: 'Gordon Ramsay (so he cooks!)', points: 11, aliases: ['gordon ramsay', 'guy fieri', 'martha stewart', 'snoop'] },
    ],
  },

  // =========================================================================
  // 3. NASHVILLE & MUSIC CITY (Local & Country Flavor!)
  // =========================================================================
  {
    id: 'nash-01',
    category: 'nashville',
    prompt: 'Name something you are 100% guaranteed to see on Lower Broadway in Nashville.',
    hostQuip: 'WOOOOO! Hear that pedal tavern coming?',
    answers: [
      { text: 'Bachelorette Parties / Matching Hats & Sashes', points: 32, aliases: ['bachelorette', 'woo girls', 'bride', 'pink cowboy hats', 'bridesmaids'] },
      { text: 'Cowboy Boots & Cowboy Hats', points: 23, aliases: ['boots', 'cowboy boots', 'cowboy hats', 'western wear', 'fringed jackets'] },
      { text: 'Pedal Taverns / Party Tractors & Buses', points: 17, aliases: ['pedal tavern', 'tractor', 'party bus', 'wagon', 'trolley'] },
      { text: 'Live Country Music / Honky-Tonks', points: 14, aliases: ['live music', 'honky tonk', 'bands', 'tootsies', 'rooftop bars', 'neon signs'] },
      { text: 'Drunk Tourists / Long Lines', points: 8, aliases: ['tourists', 'drunk people', 'crowds', 'lines'] },
      { text: 'Street Performers / Guitars', points: 6, aliases: ['buskers', 'guitars', 'street musicians', 'scooters'] },
    ],
  },
  {
    id: 'nash-02',
    category: 'nashville',
    prompt: 'Name a classic Nashville landmark or attraction.',
    hostQuip: 'If you’ve lived here 10 years, have you actually been inside?',
    answers: [
      { text: 'Grand Ole Opry', points: 29, aliases: ['opry', 'opryland', 'gaylord opryland'] },
      { text: 'Ryman Auditorium', points: 22, aliases: ['the ryman', 'ryman', 'mother church'] },
      { text: 'The Parthenon / Centennial Park', points: 16, aliases: ['parthenon', 'centennial park'] },
      { text: 'Country Music Hall of Fame', points: 13, aliases: ['hall of fame', 'johnny cash museum'] },
      { text: 'The Batman Building (AT&T Tower)', points: 11, aliases: ['batman building', 'att building', 'skyline', 'pedestrian bridge'] },
      { text: 'Broadway / Bridgestone Arena / Nissan Stadium', points: 9, aliases: ['broadway', 'bridgestone', 'nissan stadium', 'bluebird cafe', 'cheekwood', '12 south', 'belle meade'] },
    ],
  },
  {
    id: 'nash-03',
    category: 'nashville',
    prompt: 'Name a dead giveaway that someone in Nashville is a tourist (not a local).',
    hostQuip: 'Real locals avoid Broadway like the plague on Saturday night.',
    answers: [
      { text: 'Brand-New Cowboy Boots & Rhinestone Hat', points: 34, aliases: ['cowboy boots', 'cowboy hat', 'matching outfits', 'rhinestones', 'white boots', 'fringe'] },
      { text: 'Actually Hanging Out on Lower Broadway', points: 22, aliases: ['going to broadway', 'broadway', 'tootsies', 'kid rocks'] },
      { text: 'Riding a Pedal Tavern / Party Tractor', points: 17, aliases: ['pedal tavern', 'party bus', 'tractor', 'woo'] },
      { text: 'Waiting in a 2-Hour Line for Hattie B’s / Biscuit Love', points: 13, aliases: ['hattie bs', 'biscuit love', 'waiting in line', 'wings mural', 'photo at mural'] },
      { text: 'Saying “Nashvegas” / Mispronouncing Demonbreun', points: 8, aliases: ['nashvegas', 'demonbreun', 'pronouncing', 'music row'] },
      { text: 'Ordering “Shut the Cluck Up” Hot Chicken & Crying', points: 6, aliases: ['hot chicken', 'too spicy', 'scooters'] },
    ],
  },
  {
    id: 'nash-04',
    category: 'nashville',
    prompt: 'Name a country music legend or superstar everyone in Nashville knows.',
    hostQuip: 'You can practically hear the steel guitar from here.',
    answers: [
      { text: 'Dolly Parton', points: 33, aliases: ['dolly'] },
      { text: 'Johnny Cash', points: 21, aliases: ['cash', 'man in black'] },
      { text: 'Garth Brooks', points: 15, aliases: ['garth'] },
      { text: 'Morgan Wallen / Luke Combs', points: 13, aliases: ['morgan wallen', 'luke combs', 'chris stapleton', 'zach bryan'] },
      { text: 'Taylor Swift / Carrie Underwood', points: 10, aliases: ['taylor swift', 'carrie underwood', 'miranda lambert', 'shania twain', 'reba'] },
      { text: 'Willie Nelson / George Strait / Tim McGraw', points: 8, aliases: ['willie nelson', 'george strait', 'tim mcgraw', 'kenny chesney', 'alan jackson', 'hank williams', 'patsy cline'] },
    ],
  },
  {
    id: 'nash-05',
    category: 'nashville',
    prompt: 'Name something people eat or drink to survive Nashville Hot Chicken.',
    hostQuip: 'White bread and two pickles will NOT save you.',
    answers: [
      { text: 'Milk / Milkshake', points: 33, aliases: ['milk', 'milkshake', 'ice cream'] },
      { text: 'Sweet Tea / Lemonade', points: 24, aliases: ['sweet tea', 'iced tea', 'tea', 'lemonade'] },
      { text: 'White Bread / Biscuit', points: 16, aliases: ['bread', 'white bread', 'wonder bread', 'biscuit', 'roll'] },
      { text: 'Beer / Cold Drink', points: 12, aliases: ['beer', 'water', 'soda', 'coke'] },
      { text: 'Mac & Cheese / Coleslaw / Ranch', points: 9, aliases: ['mac and cheese', 'ranch', 'coleslaw', 'banana pudding', 'potato salad'] },
      { text: 'Pickles / Tums / Pepto-Bismol', points: 6, aliases: ['pickles', 'tums', 'pepto', 'napkins'] },
    ],
  },
  {
    id: 'nash-06',
    category: 'nashville',
    prompt: 'Name something Nashville locals complain about nonstop.',
    hostQuip: 'I-24 at 5 PM is basically a parking lot.',
    answers: [
      { text: 'Traffic / I-24, I-65 & I-40', points: 37, aliases: ['traffic', 'i24', 'i-24', 'i65', 'i40', 'highway', 'drivers', 'construction'] },
      { text: 'Bachelorette Parties / Tourists', points: 22, aliases: ['bachelorettes', 'tourists', 'woo girls', 'pedal taverns', 'crowds'] },
      { text: 'Cost of Living / Housing Prices / Parking', points: 17, aliases: ['rent', 'housing', 'prices', 'expensive', 'parking', 'tall and skinnies'] },
      { text: 'Crazy Weather / Summer Humidity / Tornadoes', points: 11, aliases: ['weather', 'humidity', 'heat', 'rain', 'pollen', 'allergies', 'snow panic'] },
      { text: 'New People Moving Here (California / NY)', points: 8, aliases: ['transplants', 'people moving here', 'california', 'growth'] },
      { text: 'No Public Transit / Potholes', points: 5, aliases: ['transit', 'trains', 'potholes', 'roads', 'scooters'] },
    ],
  },
  {
    id: 'nash-07',
    category: 'nashville',
    prompt: 'Name a classic cliché mentioned in almost every country song.',
    hostQuip: 'Play it backwards and you get your truck, your dog, and your boots back.',
    answers: [
      { text: 'Pickup Truck / Dirt Road', points: 31, aliases: ['truck', 'pickup', 'chevy', 'ford', 'dirt road', 'backroad', 'tailgate'] },
      { text: 'Cold Beer / Whiskey / Bourbon', points: 24, aliases: ['beer', 'whiskey', 'bourbon', 'tequila', 'drinking', 'bar', 'neon'] },
      { text: 'Heartbreak / Ex-Girlfriend or Boyfriend', points: 17, aliases: ['heartbreak', 'ex', 'girl', 'love', 'breakup', 'cheating'] },
      { text: 'Blue Jeans / Cowboy Boots', points: 12, aliases: ['boots', 'jeans', 'cutoffs', 'cowboy hat'] },
      { text: 'Hometown / Small Town / Mama', points: 9, aliases: ['mama', 'mom', 'small town', 'hometown', 'friday night', 'church'] },
      { text: 'Old Dog / Guitar / Friday Night', points: 7, aliases: ['dog', 'guitar', 'dog died', 'summer', 'moonlight', 'tennessee'] },
    ],
  },
  {
    id: 'nash-08',
    category: 'nashville',
    prompt: 'Name a Southern comfort food you HAVE to get in Tennessee.',
    hostQuip: 'Meat-and-three is a way of life.',
    answers: [
      { text: 'Nashville Hot Chicken / Fried Chicken', points: 31, aliases: ['hot chicken', 'fried chicken', 'chicken', 'hattie bs', 'princes'] },
      { text: 'Biscuits & Gravy', points: 22, aliases: ['biscuits', 'gravy', 'biscuit love', 'loveless cafe'] },
      { text: 'BBQ / Pulled Pork / Ribs', points: 18, aliases: ['bbq', 'barbecue', 'pulled pork', 'ribs', 'brisket', 'martins', 'edleys'] },
      { text: 'Mac & Cheese', points: 12, aliases: ['mac and cheese', 'macaroni'] },
      { text: 'Banana Pudding / Peach Cobbler', points: 9, aliases: ['banana pudding', 'cobbler', 'pie', 'goo goo cluster'] },
      { text: 'Cornbread / Collard Greens / Grits', points: 8, aliases: ['cornbread', 'grits', 'greens', 'fried okra', 'sweet tea', 'meat and three'] },
    ],
  },
  {
    id: 'nash-09',
    category: 'nashville',
    prompt: 'Name a Nashville neighborhood or suburb people always talk about.',
    hostQuip: 'Extra points if you know where to find free parking there.',
    answers: [
      { text: 'Franklin / Brentwood', points: 27, aliases: ['franklin', 'brentwood', 'cool springs', 'leipers fork'] },
      { text: 'East Nashville', points: 22, aliases: ['east nash', 'five points', 'inglewood'] },
      { text: '12 South / The Gulch', points: 18, aliases: ['12 south', 'twelve south', 'gulch', 'the gulch'] },
      { text: 'Downtown / Broadway', points: 14, aliases: ['downtown', 'broadway', 'midtown', 'music row'] },
      { text: 'Green Hills / Belle Meade / Hillsboro Village', points: 11, aliases: ['green hills', 'belle meade', 'hillsboro', 'sylvan park', 'belmont'] },
      { text: 'Germantown / Hendersonville / Mt. Juliet', points: 8, aliases: ['germantown', 'hendersonville', 'mt juliet', 'murfreesboro', 'gallatin', 'donelson'] },
    ],
  },
  {
    id: 'nash-10',
    category: 'nashville',
    prompt: 'Name something people buy in Nashville when the weather forecast mentions 1 inch of snow.',
    hostQuip: 'French toast emergency protocol ACTIVATED.',
    answers: [
      { text: 'Bread', points: 36, aliases: ['white bread', 'loaf of bread'] },
      { text: 'Milk', points: 31, aliases: ['gallon of milk'] },
      { text: 'Eggs', points: 15, aliases: ['dozen eggs'] },
      { text: 'Toilet Paper / Bottled Water', points: 9, aliases: ['toilet paper', 'water', 'tp'] },
      { text: 'Beer / Wine / Snacks', points: 9, aliases: ['alcohol', 'beer', 'wine', 'chips', 'firewood', 'hot chocolate'] },
    ],
  },

  // =========================================================================
  // 4. SPORTS & TAILGATING (NFL, College/SEC, NBA, NHL, Fan Life)
  // =========================================================================
  {
    id: 'sports-01',
    category: 'sports',
    prompt: 'Name something fans ALWAYS blame when their team loses a big game.',
    hostQuip: 'Spoiler: It is NEVER our team’s fault.',
    answers: [
      { text: 'The Refs / Bad Calls', points: 41, aliases: ['refs', 'referees', 'umpires', 'officials', 'rigged', 'bad call', 'penalty'] },
      { text: 'The Coach / Play Calling', points: 22, aliases: ['coach', 'play calling', 'fire the coach', 'clock management'] },
      { text: 'Injuries', points: 14, aliases: ['injured', 'hurt', 'missing players'] },
      { text: 'The Quarterback / Missed Kick', points: 11, aliases: ['qb', 'quarterback', 'kicker', 'missed field goal', 'fumble', 'interception'] },
      { text: 'The Weather / Turf / Away Crowd', points: 7, aliases: ['weather', 'rain', 'wind', 'turf', 'home field'] },
      { text: 'Someone Jinxed It / Wrong Jersey', points: 5, aliases: ['jinx', 'superstition', 'jersey', 'luck', 'announcers'] },
    ],
  },
  {
    id: 'sports-02',
    category: 'sports',
    prompt: 'Name a must-have food at a Super Bowl or tailgate party.',
    hostQuip: 'If there are no buffalo wings, I’m going home at halftime.',
    answers: [
      { text: 'Chicken Wings', points: 33, aliases: ['wings', 'buffalo wings', 'hot wings'] },
      { text: 'Chips & Dip / Queso / Guac', points: 23, aliases: ['chips', 'dip', 'queso', 'guacamole', 'salsa', 'nachos', 'rotel', 'buffalo chicken dip'] },
      { text: 'Pizza', points: 16, aliases: ['pepperoni pizza'] },
      { text: 'Burgers / Hot Dogs / Sliders', points: 13, aliases: ['burgers', 'hot dogs', 'sliders', 'brats', 'grill', 'bbq'] },
      { text: 'Chili', points: 8, aliases: ['chili dogs', 'tacos'] },
      { text: 'Pigs in a Blanket / Meatballs / Pretzels', points: 7, aliases: ['pigs in a blanket', 'meatballs', 'pretzels', 'sub sandwiches', 'beer'] },
    ],
  },
  {
    id: 'sports-03',
    category: 'sports',
    prompt: 'Name an athlete everyone immediately brings up in the G.O.A.T. debate.',
    hostQuip: 'Michael vs. LeBron starts in 3… 2… 1…',
    answers: [
      { text: 'Michael Jordan', points: 29, aliases: ['mj', 'jordan'] },
      { text: 'Tom Brady', points: 24, aliases: ['brady', 'tb12'] },
      { text: 'LeBron James', points: 17, aliases: ['lebron', 'king james'] },
      { text: 'Lionel Messi / Cristiano Ronaldo', points: 11, aliases: ['messi', 'ronaldo'] },
      { text: 'Serena Williams / Simone Biles', points: 10, aliases: ['serena', 'simone biles', 'biles'] },
      { text: 'Wayne Gretzky / Tiger Woods / Shohei Ohtani', points: 9, aliases: ['gretzky', 'tiger woods', 'tiger', 'ohtani', 'kobe', 'mahomes', 'muhammad ali', 'babe ruth', 'usain bolt', 'phelps'] },
    ],
  },
  {
    id: 'sports-04',
    category: 'sports',
    prompt: 'Name something people yell at the TV during a football game.',
    hostQuip: 'Yes, the players on TV can definitely hear you.',
    answers: [
      { text: '“Throw the Flag!” / “Are You Blind, Ref?!”', points: 32, aliases: ['flag', 'ref', 'blind', 'penalty', 'holding', 'pass interference', 'terrible call'] },
      { text: '“Run! Go! Go! Go!”', points: 23, aliases: ['go', 'run', 'run the ball', 'touchdown'] },
      { text: '“Catch the Ball!” / “Tackle Him!”', points: 18, aliases: ['catch', 'tackle', 'wrap up', 'block', 'throw it'] },
      { text: '“What Was That Play Call?!”', points: 12, aliases: ['play call', 'fire the coach', 'timeout', 'why', 'what are you doing'] },
      { text: '“Let’s Go!!” / “Touchdown!!”', points: 9, aliases: ['lets go', 'touchdown', 'boom', 'yes'] },
      { text: 'PG-13 Words We Can’t Put on the Board', points: 6, aliases: ['cuss words', 'swearing', 'curse', 'nooo', 'come on'] },
    ],
  },
  {
    id: 'sports-05',
    category: 'sports',
    prompt: 'Name a weird superstition sports fans swear actually works.',
    hostQuip: 'Don’t you DARE move from that spot on the couch.',
    answers: [
      { text: 'Wearing the Same Unwashed Jersey / Socks', points: 33, aliases: ['jersey', 'lucky shirt', 'socks', 'hat', 'unwashed', 'underwear'] },
      { text: 'Sitting in the Exact Same Seat', points: 24, aliases: ['same seat', 'couch', 'dont move', 'standing up'] },
      { text: 'Leaving the Room / Turning Off the TV', points: 16, aliases: ['leave the room', 'not watching', 'turn it off', 'bathroom'] },
      { text: 'Not Talking About a No-Hitter / Shutout / Streak', points: 12, aliases: ['jinx', 'shutout', 'no hitter', 'dont say it'] },
      { text: 'Playoff Beard / Not Shaving', points: 9, aliases: ['beard', 'playoff beard', 'shaving', 'haircut'] },
      { text: 'Eating / Drinking the Same Game-Day Thing', points: 6, aliases: ['same food', 'lucky drink', 'rally cap'] },
    ],
  },
  {
    id: 'sports-06',
    category: 'sports',
    prompt: 'Name a Tennessee or SEC sports team, mascot, or tradition.',
    hostQuip: 'Rocky Top vs. Anchor Down vs. Smashville!',
    answers: [
      { text: 'Tennessee Volunteers / Rocky Top', points: 28, aliases: ['vols', 'tennessee', 'rocky top', 'ut', 'smokey', 'neyland', 'checkerboard'] },
      { text: 'Tennessee Titans', points: 21, aliases: ['titans', 'titan up', 'nissan stadium'] },
      { text: 'Nashville Predators / Throwing Catfish', points: 18, aliases: ['predators', 'preds', 'smashville', 'catfish', 'fang fingers'] },
      { text: 'Vanderbilt Commodores', points: 12, aliases: ['vandy', 'vanderbilt', 'anchor down', 'diego pavia'] },
      { text: 'Alabama Crimson Tide / Roll Tide', points: 11, aliases: ['alabama', 'bama', 'roll tide'] },
      { text: 'Georgia Bulldogs / LSU / Ole Miss / Nashville SC', points: 10, aliases: ['georgia', 'dawgs', 'lsu', 'ole miss', 'kentucky', 'auburn', 'florida', 'texas', 'nashville sc', 'grizzlies', 'sounds'] },
    ],
  },
  {
    id: 'sports-07',
    category: 'sports',
    prompt: 'Name a classic sports movie that even non-sports fans love.',
    hostQuip: 'Clear eyes, full hearts, can’t lose.',
    answers: [
      { text: 'Remember the Titans', points: 27, aliases: ['titans', 'denzel'] },
      { text: 'The Sandlot', points: 21, aliases: ['sandlot', 'youre killing me smalls', 'smalls'] },
      { text: 'Rocky / Creed', points: 16, aliases: ['rocky', 'creed', 'balboa'] },
      { text: 'Happy Gilmore / Caddyshack', points: 13, aliases: ['happy gilmore', 'caddyshack', 'adam sandler'] },
      { text: 'The Blind Side / Rudy / Miracle', points: 12, aliases: ['blind side', 'rudy', 'miracle', 'friday night lights', 'longest yard'] },
      { text: 'Space Jam / Moneyball / Dodgeball', points: 11, aliases: ['space jam', 'moneyball', 'dodgeball', 'mighty ducks', 'talladega nights', 'air bud', 'karate kid'] },
    ],
  },
  {
    id: 'sports-08',
    category: 'sports',
    prompt: 'Name a backyard or party game people get WAY too competitive playing.',
    hostQuip: 'Somebody always argues about stepping over the line.',
    answers: [
      { text: 'Cornhole', points: 33, aliases: ['bags', 'bean bag'] },
      { text: 'Pickleball', points: 21, aliases: ['pickle ball'] },
      { text: 'Ping Pong / Beer Pong', points: 15, aliases: ['ping pong', 'table tennis', 'beer pong', 'cup pong'] },
      { text: 'Spikeball / KanJam / Ladder Toss', points: 11, aliases: ['spikeball', 'kanjam', 'ladder golf', 'horseshoes', 'bocce', 'washers'] },
      { text: 'Uno / Monopoly / Spades / Poker', points: 11, aliases: ['uno', 'monopoly', 'poker', 'cards', 'euchre', 'spades', 'phase 10', 'catan'] },
      { text: 'Bowling / Topgolf / Mini Golf', points: 9, aliases: ['bowling', 'golf', 'topgolf', 'mini golf', 'darts', 'pool', 'volleyball'] },
    ],
  },
  {
    id: 'sports-09',
    category: 'sports',
    prompt: 'Name a reason someone loses their Fantasy Football league.',
    hostQuip: 'Hope you enjoy your 24-hour Waffle House punishment!',
    answers: [
      { text: 'Injuries to Star Players', points: 36, aliases: ['injuries', 'hurt', 'acl', 'ir'] },
      { text: 'Forgot to Set Lineup / Bye Weeks', points: 22, aliases: ['forgot', 'bye week', 'didnt set lineup', 'benched'] },
      { text: 'Drafted a Bust in Round 1', points: 17, aliases: ['bad draft', 'bust', 'auto draft', 'autodraft'] },
      { text: 'Benched the Guy Who Scored 35 Points', points: 13, aliases: ['wrong starter', 'bench', 'sat him', 'tinker'] },
      { text: 'Bad Trades / Always Playing the Highest Scorer', points: 12, aliases: ['bad trade', 'schedule', 'bad luck', 'points against'] },
    ],
  },
  {
    id: 'sports-10',
    category: 'sports',
    prompt: 'Name something people watch the Super Bowl for BESIDES the actual football game.',
    hostQuip: 'Honestly, half the room stops talking only during the commercials.',
    answers: [
      { text: 'The Commercials', points: 38, aliases: ['commercials', 'ads'] },
      { text: 'The Halftime Show', points: 31, aliases: ['halftime', 'concert', 'music', 'performer'] },
      { text: 'The Food & Drinks / Party', points: 17, aliases: ['food', 'snacks', 'wings', 'drinks', 'party', 'hanging out'] },
      { text: 'Super Bowl Squares / Bets', points: 8, aliases: ['squares', 'gambling', 'betting', 'prop bets', 'money'] },
      { text: 'The Puppy Bowl / Celebrities in the Crowd', points: 6, aliases: ['puppy bowl', 'taylor swift', 'celebrities', 'national anthem'] },
    ],
  },
  {
    id: 'sports-11',
    category: 'sports',
    prompt: 'Name something ridiculously overpriced at a stadium or concert.',
    hostQuip: 'That’ll be $19.50 before tip.',
    answers: [
      { text: 'Beer / Drinks / Alcohol', points: 36, aliases: ['beer', 'alcohol', 'drinks', 'margarita', 'seltzer', 'cocktail'] },
      { text: 'Parking', points: 21, aliases: ['parking lot', 'uber', 'valet'] },
      { text: 'Hot Dogs / Nachos / Food', points: 18, aliases: ['food', 'hot dog', 'nachos', 'chicken tenders', 'burger', 'popcorn', 'pretzel'] },
      { text: 'Bottled Water / Soda', points: 12, aliases: ['water', 'soda', 'coke', 'lemonade'] },
      { text: 'Jerseys / Merch / T-Shirts', points: 8, aliases: ['merch', 'jersey', 'shirt', 'hat', 'hoodie'] },
      { text: 'Tickets / Ticketmaster Fees', points: 5, aliases: ['tickets', 'fees', 'ticketmaster'] },
    ],
  },

  // =========================================================================
  // 5. HOT TAKES & MODERN LIFE ("Etc." — Teenagers & Adults)
  // =========================================================================
  {
    id: 'life-01',
    category: 'modern-life',
    prompt: 'Name an excuse people give when they’re 20 minutes late (even though they just left the house).',
    hostQuip: '“I’m literally 5 minutes away!” — still putting on shoes.',
    answers: [
      { text: 'Traffic / Wreck on the Highway', points: 38, aliases: ['traffic', 'accident', 'wreck', 'construction', 'train'] },
      { text: 'Couldn’t Find Parking', points: 18, aliases: ['parking', 'park'] },
      { text: 'Got Stuck Behind Something / Slow Driver / Red Lights', points: 14, aliases: ['red lights', 'school bus', 'stuck', 'detour'] },
      { text: 'Lost Keys / Phone / Wallet', points: 12, aliases: ['keys', 'wallet', 'phone', 'forgot something'] },
      { text: 'Work / Kids / Dog Held Me Up', points: 10, aliases: ['work', 'meeting', 'kids', 'dog', 'pet', 'phone call'] },
      { text: 'Had to Get Gas / Coffee Line Was Long', points: 8, aliases: ['gas', 'starbucks', 'coffee', 'alarm', 'overslept'] },
    ],
  },
  {
    id: 'life-02',
    category: 'modern-life',
    prompt: 'Name a huge “ick” or red flag on a first date.',
    hostQuip: 'Check please!!',
    answers: [
      { text: 'Rude to the Waiter / Server', points: 33, aliases: ['rude to waiter', 'rude', 'bad tipper', 'no tip', 'waitress', 'server', 'staff'] },
      { text: 'On Their Phone the Whole Time', points: 24, aliases: ['phone', 'texting', 'scrolling', 'tiktok'] },
      { text: 'Only Talks About Themselves / Their Ex', points: 19, aliases: ['talks about ex', 'ex', 'bragging', 'ego', 'interrupts', 'talks about themselves'] },
      { text: 'Chews Loudly / Bad Hygiene / Bad Breath', points: 11, aliases: ['chewing', 'smells', 'hygiene', 'bad breath', 'mouth open'] },
      { text: 'Shows Up Late / No Effort', points: 7, aliases: ['late', 'flaky', 'sloppy'] },
      { text: 'Splits the Bill to the Exact Penny / Forgets Wallet', points: 6, aliases: ['cheap', 'wallet', 'bill', 'venmo request', 'pay'] },
    ],
  },
  {
    id: 'life-03',
    category: 'modern-life',
    prompt: 'Name something people definitely “borrow” forever from a hotel room.',
    hostQuip: 'Hey, I paid for the room!',
    answers: [
      { text: 'Mini Shampoo / Soap / Lotion', points: 39, aliases: ['shampoo', 'soap', 'conditioner', 'lotion', 'toiletries'] },
      { text: 'Pens & Notepads', points: 20, aliases: ['pen', 'pens', 'notepad', 'paper'] },
      { text: 'Towels / Washcloths', points: 15, aliases: ['towel', 'towels', 'robe', 'bathrobe', 'slippers'] },
      { text: 'Coffee Pods / Tea Bags / Sugar', points: 12, aliases: ['coffee', 'tea', 'k cups', 'cups', 'water'] },
      { text: 'Room Key Card', points: 8, aliases: ['key', 'key card', 'room key'] },
      { text: 'Hangers / Pillows / Batteries', points: 6, aliases: ['pillows', 'hangers', 'batteries', 'bible', 'hair dryer'] },
    ],
  },
  {
    id: 'life-04',
    category: 'modern-life',
    prompt: 'Name the #1 thing families or friends fight about on a long road trip.',
    hostQuip: 'Whoever drives picks the music — shotgun shuts their cakehole.',
    answers: [
      { text: 'Music / Aux Cord / Radio', points: 31, aliases: ['music', 'aux', 'radio', 'playlist', 'podcast', 'dj'] },
      { text: 'Where / When to Stop for Food or Bathroom', points: 25, aliases: ['bathroom', 'pee', 'food', 'stops', 'buc-ees', 'rest stop', 'hungry'] },
      { text: 'Temperature / AC / Windows', points: 16, aliases: ['ac', 'temperature', 'cold', 'hot', 'heat', 'air conditioning'] },
      { text: 'Directions / Backseat Driving', points: 14, aliases: ['directions', 'gps', 'driving', 'speeding', 'backseat driver', 'google maps'] },
      { text: 'Who Gets Front Seat / Shotgun', points: 8, aliases: ['shotgun', 'front seat', 'leg room', 'seat'] },
      { text: 'Leaving on Time / Packing Too Much', points: 6, aliases: ['late', 'luggage', 'packing', 'trunk', 'snacks'] },
    ],
  },
  {
    id: 'life-05',
    category: 'modern-life',
    prompt: 'Name the worst text message to receive out of nowhere.',
    hostQuip: 'Instant heart rate spike: 180 BPM.',
    answers: [
      { text: '“We need to talk.”', points: 42, aliases: ['we need to talk', 'can we talk', 'call me'] },
      { text: '“K.” / Just a Thumbs Up', points: 17, aliases: ['k', 'ok', 'thumbs up', 'fine', 'period'] },
      { text: '“Where are you?!” / “Did you forget?”', points: 15, aliases: ['where are you', 'did you forget', 'youre late'] },
      { text: '“Your flight has been canceled / delayed.”', points: 11, aliases: ['flight canceled', 'delayed', 'airline', 'bank fraud', 'declined'] },
      { text: 'Boss / Teacher: “Can you come in / Stay late?”', points: 9, aliases: ['boss', 'work', 'come in', 'shift', 'grade', 'meeting'] },
      { text: '“Are you awake?” / 3 Missed Calls from Mom', points: 6, aliases: ['mom', 'missed call', 'u up', 'who is this', 'wrong person'] },
    ],
  },
  {
    id: 'life-06',
    category: 'modern-life',
    prompt: 'Name the most annoying person to sit near on an airplane.',
    hostQuip: 'Put your shoes BACK ON, sir.',
    answers: [
      { text: 'Seat Kicker', points: 28, aliases: ['kicking seat', 'kicking', 'kids kicking'] },
      { text: 'Crying / Screaming Baby', points: 23, aliases: ['baby', 'crying baby', 'toddler', 'screaming kid'] },
      { text: 'Barefoot / Smelly Feet Person', points: 17, aliases: ['bare feet', 'barefoot', 'socks off', 'feet', 'smelly', 'bad smell', 'stinky food'] },
      { text: 'Watching Videos / TikTok Without Headphones', points: 13, aliases: ['no headphones', 'loud phone', 'speaker', 'loud talker', 'snoring'] },
      { text: 'Full-Recliner / Armrest Hog', points: 11, aliases: ['reclining', 'recline', 'armrest', 'manspreading', 'middle seat'] },
      { text: 'Person Who Won’t Stop Talking to You', points: 8, aliases: ['talker', 'chatty', 'talks too much', 'drunk'] },
    ],
  },
  {
    id: 'life-07',
    category: 'modern-life',
    prompt: 'Name a white lie almost EVERY adult or teenager tells regularly.',
    hostQuip: '“I’ve read and agree to the Terms & Conditions.”',
    answers: [
      { text: '“I’m on my way!” (Haven’t Left)', points: 33, aliases: ['on my way', 'omw', '5 minutes away', 'almost there'] },
      { text: '“I’m fine / Doing great!”', points: 22, aliases: ['im fine', 'good', 'doing great', 'not tired'] },
      { text: '“Sorry, I didn’t see your text / My phone died.”', points: 17, aliases: ['didnt see text', 'phone died', 'busy', 'missed your call'] },
      { text: '“I’ll start Monday / Just 5 more minutes.”', points: 11, aliases: ['five more minutes', 'start monday', 'going to bed', 'one more episode'] },
      { text: '“I got it on sale / It wasn’t expensive!”', points: 9, aliases: ['on sale', 'price', 'how much it cost', 'cheap'] },
      { text: '“Yes, I floss every day.” / “I read the Terms.”', points: 8, aliases: ['floss', 'dentist', 'terms and conditions', 'age', 'weight', 'love your cooking'] },
    ],
  },
  {
    id: 'life-08',
    category: 'modern-life',
    prompt: 'Name the FIRST thing you’d buy if you won $100 million in the lottery tonight.',
    hostQuip: 'I wouldn’t tell anyone… but there would be signs.',
    answers: [
      { text: 'Dream House / Mansion / Beach House', points: 36, aliases: ['house', 'mansion', 'home', 'lake house', 'ranch', 'land'] },
      { text: 'Dream Car / Truck', points: 22, aliases: ['car', 'truck', 'porsche', 'ferrari', 'lamborghini', 'g wagon'] },
      { text: 'Pay Off Debt / Mortgage / Student Loans', points: 16, aliases: ['debt', 'mortgage', 'loans', 'bills', 'parents house'] },
      { text: 'First-Class Vacation / Private Jet / Boat', points: 13, aliases: ['vacation', 'travel', 'trip', 'jet', 'yacht', 'boat'] },
      { text: 'Investments / Financial Advisor / Lawyer', points: 7, aliases: ['invest', 'stocks', 'lawyer', 'accountant', 'savings'] },
      { text: 'Gifts for Family / Charity / Sports Team', points: 6, aliases: ['family', 'parents', 'charity', 'church', 'shopping spree', 'rolex'] },
    ],
  },
  {
    id: 'life-09',
    category: 'modern-life',
    prompt: 'Name something people pretend to understand when they really have no clue.',
    hostQuip: 'Just nod and say “yeah, totally.”',
    answers: [
      { text: 'Taxes / Finance / Crypto / Stocks', points: 32, aliases: ['taxes', 'crypto', 'bitcoin', 'stocks', '401k', 'investing', 'mortgage', 'insurance'] },
      { text: 'Cars / Engine Problems', points: 21, aliases: ['cars', 'mechanic', 'engine', 'oil change', 'check engine light'] },
      { text: 'Wine / Fancy Menus / Coffee Orders', points: 15, aliases: ['wine', 'french food', 'menus', 'sushi', 'art'] },
      { text: 'AI / Tech / How Wi-Fi Actually Works', points: 14, aliases: ['ai', 'tech', 'coding', 'wifi', 'computers', 'blockchain'] },
      { text: 'Politics / Laws / Sports Rules (Offsides / Balk)', points: 10, aliases: ['politics', 'laws', 'offsides', 'balk', 'rules'] },
      { text: 'Directions / Instructions / IKEA Manuals', points: 8, aliases: ['directions', 'ikea', 'instructions', 'math', 'grammar'] },
    ],
  },
  {
    id: 'life-10',
    category: 'modern-life',
    prompt: 'Name something you find at the bottom of almost every car or purse.',
    hostQuip: 'That fry has been there since 2024 and looks untouched.',
    answers: [
      { text: 'Old Receipts / Trash / Wrappers', points: 31, aliases: ['receipts', 'trash', 'wrappers', 'napkins', 'tissues'] },
      { text: 'Loose Change / Coins', points: 22, aliases: ['change', 'coins', 'pennies', 'quarters', 'money'] },
      { text: 'Lip Balm / ChapStick / Hair Ties', points: 17, aliases: ['chapstick', 'lip balm', 'lip gloss', 'hair tie', 'bobby pins', 'scrunchie'] },
      { text: 'A Rogue French Fry / Crumbs / Gum', points: 14, aliases: ['french fry', 'fries', 'crumbs', 'gum', 'mints', 'candy'] },
      { text: 'Pens / Sunglasses / Phone Charger', points: 10, aliases: ['pen', 'pens', 'sunglasses', 'charger', 'cable'] },
      { text: 'Sauce Packets / Straws / Gift Cards', points: 6, aliases: ['ketchup', 'sauce', 'chick fil a sauce', 'straws', 'keys'] },
    ],
  },
  {
    id: 'life-11',
    category: 'modern-life',
    prompt: 'Name a totally valid excuse to cancel plans at the last minute.',
    hostQuip: 'Nothing feels better than plans you didn’t want to go to getting canceled.',
    answers: [
      { text: 'Sick / Stomach Bug / Migraine', points: 39, aliases: ['sick', 'headache', 'migraine', 'fever', 'stomach', 'food poisoning', 'not feeling well'] },
      { text: 'Family / Kid / Pet Emergency', points: 23, aliases: ['family emergency', 'kids', 'dog', 'pet', 'emergency'] },
      { text: 'Car Trouble / Flat Tire', points: 15, aliases: ['car', 'flat tire', 'battery dead', 'car trouble'] },
      { text: 'Bad Weather / Storm', points: 11, aliases: ['weather', 'storm', 'snow', 'rain', 'tornado'] },
      { text: 'Stuck at Work / Late Meeting', points: 12, aliases: ['work', 'overtime', 'boss', 'exhausted', 'tired'] },
    ],
  },
  {
    id: 'life-12',
    category: 'modern-life',
    prompt: 'Name something teenagers and adults both spend WAY too much money on.',
    hostQuip: 'Iced coffee is a necessity, not a luxury.',
    answers: [
      { text: 'Coffee / Starbucks / Energy Drinks', points: 30, aliases: ['coffee', 'starbucks', 'iced coffee', 'boba', 'celsius', 'red bull', 'drinks'] },
      { text: 'Eating Out / DoorDash / Fast Food', points: 27, aliases: ['food', 'doordash', 'uber eats', 'delivery', 'fast food', 'restaurants', 'eating out'] },
      { text: 'Clothes / Shoes / Sneakers', points: 18, aliases: ['clothes', 'shoes', 'sneakers', 'lululemon', 'shopping', 'amazon'] },
      { text: 'Concert / Sports Tickets', points: 11, aliases: ['concerts', 'tickets', 'taylor swift', 'games', 'travel'] },
      { text: 'Streaming / Subscriptions / Video Games', points: 8, aliases: ['streaming', 'subscriptions', 'netflix', 'video games', 'apps'] },
      { text: 'Skincare / Makeup / Hair / Nails', points: 6, aliases: ['sephora', 'makeup', 'skincare', 'nails', 'hair', 'pets'] },
    ],
  },
];

// =========================================================================
// FAST MONEY BONUS ROUND POOL (25 snappy rapid-fire questions!)
// =========================================================================
const FAST_MONEY_QUESTIONS = [
  {
    id: 'fm-01',
    prompt: 'Name a popular Christmas cookie.',
    answers: [
      { text: 'Sugar Cookie', points: 38, aliases: ['sugar', 'frosted', 'cutout'] },
      { text: 'Gingerbread', points: 26, aliases: ['gingerbread man', 'ginger'] },
      { text: 'Snickerdoodle', points: 14, aliases: ['cinnamon'] },
      { text: 'Chocolate Chip', points: 12, aliases: ['choc chip'] },
      { text: 'Peanut Butter Blossom', points: 10, aliases: ['peanut butter', 'hershey kiss', 'shortbread', 'peppermint'] },
    ],
  },
  {
    id: 'fm-02',
    prompt: 'Name something you find on Broadway in Nashville.',
    answers: [
      { text: 'Honky-Tonk / Bar', points: 36, aliases: ['bar', 'bars', 'honky tonk', 'tootsies', 'rooftop'] },
      { text: 'Cowboy Boots', points: 24, aliases: ['boots', 'boot store', 'cowboy hats'] },
      { text: 'Live Music / Bands', points: 20, aliases: ['music', 'band', 'guitar', 'singers'] },
      { text: 'Bachelorette Party', points: 12, aliases: ['bachelorettes', 'woo girls', 'tourists'] },
      { text: 'Pedal Tavern / Neon Lights', points: 8, aliases: ['pedal tavern', 'tractor', 'neon'] },
    ],
  },
  {
    id: 'fm-03',
    prompt: 'Name a sport played with a round ball.',
    answers: [
      { text: 'Basketball', points: 35, aliases: ['bball', 'nba'] },
      { text: 'Soccer', points: 28, aliases: ['futbol'] },
      { text: 'Baseball / Softball', points: 18, aliases: ['baseball', 'softball'] },
      { text: 'Golf / Tennis', points: 11, aliases: ['golf', 'tennis', 'pickleball'] },
      { text: 'Volleyball / Bowling', points: 8, aliases: ['volleyball', 'bowling', 'dodgeball', 'ping pong'] },
    ],
  },
  {
    id: 'fm-04',
    prompt: 'Name a social media app teens check first thing in the morning.',
    answers: [
      { text: 'TikTok', points: 37, aliases: ['tik tok'] },
      { text: 'Instagram', points: 27, aliases: ['insta', 'ig'] },
      { text: 'Snapchat', points: 21, aliases: ['snap'] },
      { text: 'YouTube / X (Twitter)', points: 9, aliases: ['youtube', 'twitter', 'x', 'reddit'] },
      { text: 'Messages / Group Chat', points: 6, aliases: ['text', 'texts', 'imessage', 'discord', 'bereal'] },
    ],
  },
  {
    id: 'fm-05',
    prompt: 'Name something Santa has on his sleigh or outfit.',
    answers: [
      { text: 'Red Suit / Coat', points: 32, aliases: ['red suit', 'coat', 'belt', 'buckle'] },
      { text: 'Bag of Presents / Toys', points: 29, aliases: ['presents', 'gifts', 'toys', 'sack', 'bag'] },
      { text: 'Santa Hat / White Beard', points: 21, aliases: ['hat', 'beard', 'boots'] },
      { text: 'Reindeer / Rudolph', points: 12, aliases: ['reindeer', 'rudolph'] },
      { text: 'Jingle Bells / Cookies', points: 6, aliases: ['bells', 'sleigh bells', 'cookies'] },
    ],
  },
  {
    id: 'fm-06',
    prompt: 'Name a movie starring Will Ferrell or Adam Sandler.',
    answers: [
      { text: 'Elf', points: 36, aliases: ['buddy'] },
      { text: 'Happy Gilmore', points: 22, aliases: ['gilmore'] },
      { text: 'Step Brothers', points: 17, aliases: ['stepbrothers'] },
      { text: 'Talladega Nights / Anchorman', points: 14, aliases: ['talladega nights', 'ricky bobby', 'anchorman'] },
      { text: 'Billy Madison / Grown Ups / Waterboy', points: 11, aliases: ['billy madison', 'grown ups', 'waterboy', '50 first dates', 'wedding singer'] },
    ],
  },
  {
    id: 'fm-07',
    prompt: 'Name a famous country singer with a one-word nickname or iconic first name.',
    answers: [
      { text: 'Dolly (Parton)', points: 44, aliases: ['dolly', 'dolly parton'] },
      { text: 'Reba (McEntire)', points: 21, aliases: ['reba'] },
      { text: 'Willie (Nelson)', points: 15, aliases: ['willie', 'willie nelson'] },
      { text: 'Garth (Brooks)', points: 12, aliases: ['garth', 'garth brooks'] },
      { text: 'Shania / Jelly Roll / Lainey', points: 8, aliases: ['shania', 'jelly roll', 'johnny', 'hank', 'post malone', 'morgan'] },
    ],
  },
  {
    id: 'fm-08',
    prompt: 'Name an NFL quarterback everyone knows.',
    answers: [
      { text: 'Patrick Mahomes', points: 39, aliases: ['mahomes'] },
      { text: 'Tom Brady', points: 25, aliases: ['brady'] },
      { text: 'Josh Allen / Lamar Jackson', points: 16, aliases: ['josh allen', 'lamar jackson', 'lamar'] },
      { text: 'Joe Burrow / Peyton Manning', points: 12, aliases: ['burrow', 'joe burrow', 'peyton manning', 'manning'] },
      { text: 'Jalen Hurts / Dak Prescott / Aaron Rodgers', points: 8, aliases: ['hurts', 'jalen hurts', 'dak', 'rodgers', 'cj stroud', 'jayden daniels'] },
    ],
  },
  {
    id: 'fm-09',
    prompt: 'Name a coffee order people get at Starbucks.',
    answers: [
      { text: 'Iced Coffee / Cold Brew', points: 31, aliases: ['iced coffee', 'cold brew', 'iced latte'] },
      { text: 'Caramel Macchiato', points: 23, aliases: ['caramel', 'macchiato'] },
      { text: 'Pumpkin Spice / Peppermint Mocha', points: 20, aliases: ['psl', 'pumpkin spice', 'peppermint mocha', 'mocha'] },
      { text: 'Frappuccino', points: 15, aliases: ['frap', 'frappe'] },
      { text: 'Pink Drink / Matcha / Refresher', points: 11, aliases: ['pink drink', 'matcha', 'refresher', 'chai', 'latte', 'americano'] },
    ],
  },
  {
    id: 'fm-10',
    prompt: 'Name something people hang on a Christmas tree.',
    answers: [
      { text: 'Ornaments', points: 42, aliases: ['ornament', 'balls', 'bulbs'] },
      { text: 'Lights', points: 28, aliases: ['string lights', 'christmas lights'] },
      { text: 'Star / Angel', points: 15, aliases: ['star', 'angel', 'tree topper'] },
      { text: 'Tinsel / Garland / Ribbon', points: 10, aliases: ['tinsel', 'garland', 'ribbon', 'popcorn'] },
      { text: 'Candy Canes', points: 5, aliases: ['candy cane'] },
    ],
  },
  {
    id: 'fm-11',
    prompt: 'Name a famous pizza topping.',
    answers: [
      { text: 'Pepperoni', points: 48, aliases: ['pep'] },
      { text: 'Extra Cheese', points: 20, aliases: ['cheese'] },
      { text: 'Sausage', points: 14, aliases: ['italian sausage'] },
      { text: 'Mushrooms / Peppers', points: 10, aliases: ['mushroom', 'mushrooms', 'peppers', 'olives', 'onions'] },
      { text: 'Pineapple / Bacon / Ham', points: 8, aliases: ['pineapple', 'hawaiian', 'bacon', 'ham', 'jalapeno', 'bbq chicken'] },
    ],
  },
  {
    id: 'fm-12',
    prompt: 'Name a state that borders Tennessee.',
    answers: [
      { text: 'Kentucky', points: 29, aliases: ['ky'] },
      { text: 'Georgia', points: 23, aliases: ['ga'] },
      { text: 'Alabama', points: 18, aliases: ['al', 'bama'] },
      { text: 'North Carolina', points: 15, aliases: ['nc'] },
      { text: 'Virginia / Mississippi / Arkansas / Missouri', points: 15, aliases: ['virginia', 'va', 'mississippi', 'ms', 'arkansas', 'ar', 'missouri', 'mo'] },
    ],
  },
  {
    id: 'fm-13',
    prompt: 'Name a dipping sauce people obsess over.',
    answers: [
      { text: 'Ranch', points: 36, aliases: ['ranch dressing'] },
      { text: 'Chick-fil-A Sauce', points: 23, aliases: ['cfa sauce', 'chickfila sauce'] },
      { text: 'Ketchup', points: 16, aliases: ['catsup'] },
      { text: 'Honey Mustard / BBQ Sauce', points: 14, aliases: ['honey mustard', 'bbq', 'barbecue'] },
      { text: 'Cane’s Sauce / Buffalo / Queso', points: 11, aliases: ['canes sauce', 'buffalo', 'hot sauce', 'queso', 'salsa', 'garlic'] },
    ],
  },
  {
    id: 'fm-14',
    prompt: 'Name a holiday besides Christmas where people get off work or school.',
    answers: [
      { text: 'Thanksgiving', points: 39, aliases: ['turkey day'] },
      { text: 'Fourth of July', points: 24, aliases: ['4th of july', 'independence day', 'july 4th'] },
      { text: 'New Year’s Day', points: 16, aliases: ['new years', 'new year'] },
      { text: 'Memorial Day / Labor Day', points: 13, aliases: ['memorial day', 'labor day'] },
      { text: 'Easter / MLK Day / Presidents Day', points: 8, aliases: ['easter', 'mlk', 'presidents day', 'juneteenth', 'veterans day'] },
    ],
  },
  {
    id: 'fm-15',
    prompt: 'Name something you plug in before going to sleep.',
    answers: [
      { text: 'Phone', points: 62, aliases: ['iphone', 'cell phone', 'smartphone'] },
      { text: 'Apple Watch / AirPods / Earbuds', points: 14, aliases: ['watch', 'smartwatch', 'airpods', 'headphones'] },
      { text: 'Laptop / iPad / Tablet', points: 11, aliases: ['laptop', 'ipad', 'tablet', 'computer', 'kindle'] },
      { text: 'Fan / Sound Machine / Humidifier', points: 8, aliases: ['fan', 'sound machine', 'white noise', 'humidifier', 'cpap'] },
      { text: 'Nightlight / Heated Blanket / Car', points: 5, aliases: ['nightlight', 'lamp', 'heated blanket', 'tesla', 'ev', 'christmas tree'] },
    ],
  },
];

// =========================================================================
// SMART NORMALIZATION & FUZZY ANSWER MATCHING
// =========================================================================
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'their', 'his', 'her', 'its',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about',
  'and', 'or', 'is', 'are', 'was', 'were', 'be', 'being', 'been',
  'it', 'that', 'this', 'they', 'them', 'you', 'we', 'i', 'me', 'some',
  'too', 'very', 'really', 'just', 'always', 'never', 'getting', 'having',
]);

const SYNONYM_MAP = {
  xmas: 'christmas',
  bball: 'basketball',
  tbell: 'taco bell',
  cfa: 'chick fil a',
  tswift: 'taylor swift',
  vandy: 'vanderbilt',
  preds: 'predators',
  vols: 'volunteers',
  bama: 'alabama',
  insta: 'instagram',
  ig: 'instagram',
  snap: 'snapchat',
  tt: 'tiktok',
  refs: 'referee',
  ref: 'referee',
  referees: 'referee',
  qb: 'quarterback',
  guac: 'guacamole',
  mac: 'macaroni',
  bbq: 'barbecue',
  omw: 'on my way',
  cocoa: 'hot chocolate',
  booze: 'alcohol',
  liquor: 'alcohol',
  presents: 'gift',
  gifts: 'gift',
  movies: 'movie',
  songs: 'song',
  tickets: 'ticket',
};

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemWord(w) {
  let s = SYNONYM_MAP[w] || w;
  if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y';
  else if (s.length > 4 && s.endsWith('es')) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  return s;
}

function tokenize(raw) {
  const norm = normalizeText(raw);
  if (!norm) return [];
  return norm
    .split(' ')
    .map((w) => stemWord(w))
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const temp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[a.length];
}

function scoreCandidate(guessNorm, guessTokens, candidateRaw) {
  const candNorm = normalizeText(candidateRaw);
  if (!candNorm || !guessNorm) return 0;
  if (guessNorm === candNorm) return 1.0;

  // Substring containment (require meaningful length >= 3)
  if (guessNorm.length >= 3 && (candNorm.includes(guessNorm) || guessNorm.includes(candNorm))) {
    const ratio = Math.min(guessNorm.length, candNorm.length) / Math.max(guessNorm.length, candNorm.length);
    if (ratio >= 0.42 || guessNorm.length >= 4) return Math.max(0.84, 0.72 + ratio * 0.25);
  }

  // Edit similarity for typos ("pizaa", "mariah cary", "chcikfila")
  const maxLen = Math.max(guessNorm.length, candNorm.length);
  if (maxLen >= 4) {
    const dist = levenshtein(guessNorm, candNorm);
    const sim = 1 - dist / maxLen;
    if (sim >= 0.78) return sim;
  }

  // Token-level overlap + fuzzy token match
  const candTokens = tokenize(candidateRaw);
  if (!guessTokens.length || !candTokens.length) return 0;

  let hits = 0;
  for (const gt of guessTokens) {
    let bestTok = 0;
    for (const ct of candTokens) {
      if (gt === ct) {
        bestTok = 1;
        break;
      }
      if (gt.length >= 4 && ct.length >= 4) {
        if (ct.includes(gt) || gt.includes(ct)) {
          bestTok = Math.max(bestTok, 0.85);
        } else {
          const d = levenshtein(gt, ct);
          if (d <= 1 || (Math.max(gt.length, ct.length) >= 6 && d <= 2)) {
            bestTok = Math.max(bestTok, 0.8);
          }
        }
      }
    }
    hits += bestTok;
  }

  const recallGuess = hits / guessTokens.length;
  const recallCand = hits / candTokens.length;
  if (hits >= 1 && (recallCand >= 0.65 || recallGuess >= 0.75)) {
    return Math.min(0.95, (recallGuess + recallCand) / 2 + 0.12);
  }
  return 0;
}

/**
 * Deterministically match a player's guess against a question's answers.
 * Skips already-revealed indices if provided.
 */
function matchAnswer(guess, question, revealedSet = new Set()) {
  const guessNorm = normalizeText(guess);
  if (!guessNorm || guessNorm.length < 2 || !question?.answers?.length) {
    return { matched: false, index: -1, confidence: 0, alreadyRevealed: false };
  }

  const guessTokens = tokenize(guess);
  let best = { index: -1, confidence: 0, alreadyRevealed: false };

  question.answers.forEach((ans, idx) => {
    // Split slash-separated display labels into individual candidates too
    const parts = String(ans.text || '').split('/').map((s) => s.trim()).filter(Boolean);
    const candidates = [ans.text, ...parts, ...(ans.aliases || [])];
    let topScore = 0;
    for (const c of candidates) {
      const sc = scoreCandidate(guessNorm, guessTokens, c);
      if (sc > topScore) topScore = sc;
    }

    const isRev = revealedSet.has(idx);
    // Prefer unrevealed match over revealed match on ties
    const effective = topScore - (isRev ? 0.02 : 0);
    if (effective > best.confidence) {
      best = { index: idx, confidence: topScore, alreadyRevealed: isRev, answer: ans };
    }
  });

  if (best.confidence >= 0.76) {
    return {
      matched: !best.alreadyRevealed,
      alreadyRevealed: best.alreadyRevealed,
      index: best.index,
      confidence: +best.confidence.toFixed(2),
      answer: best.answer,
    };
  }
  return { matched: false, index: -1, confidence: +best.confidence.toFixed(2), alreadyRevealed: false };
}

const FEUD_GEMINI_FAST_CHAIN = [
  { model: 'gemini-helium', thinkingLevel: 'MINIMAL', stripSampling: true },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'LOW', stripSampling: true },
  { model: 'gemini-3.8-flash', thinkingLevel: 'LOW', stripSampling: false },
];

const FEUD_GEMINI_CREATIVE_CHAIN = [
  { model: 'gemini-helium', thinkingLevel: 'LOW', stripSampling: true },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'LOW', stripSampling: true },
  { model: 'gemini-3.8-flash', thinkingLevel: 'LOW', stripSampling: false },
];

function extractFeudGeminiText(data) {
  return (data?.candidates?.[0]?.content?.parts || [])
    .filter((p) => p && !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function parseFeudGeminiJson(raw) {
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

/**
 * Optional Gemini Helium AI Answer Judge: catches creative teen slang/phrasings
 * when the deterministic matcher isn't confident. Never blocks if key missing/fails.
 */
async function judgeGuessWithAI(guess, question, revealedIndices = []) {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey || !guess || !question?.answers?.length) return null;

  const remaining = question.answers
    .map((a, idx) => ({ idx, text: a.text, revealed: revealedIndices.includes(idx) }));

  const prompt = [
    `You are the official Family Feud game show judge (generous & fun like Steve Harvey at a lively party).`,
    `Survey Question: "${question.prompt}"`,
    `Board Answers (0-indexed):`,
    ...remaining.map((r) => `${r.idx}: "${r.text}"${r.revealed ? ' [ALREADY ON BOARD]' : ''}`),
    `Player's Guess: "${String(guess).slice(0, 100)}"`,
    `Does the player's guess clearly mean the same concept as one of the board answers?`,
    `Be fairly generous with slang, abbreviations, and synonyms, but do NOT stretch unrelated guesses.`,
    `Respond ONLY with valid JSON: {"matchIndex": <integer 0..${remaining.length - 1} or -1 if no match>, "reason": "<short 5-word note>"}`,
  ].join('\n');

  for (const spec of FEUD_GEMINI_FAST_CHAIN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const generationConfig = {
        responseMimeType: 'application/json',
        maxOutputTokens: 512,
        thinkingConfig: { thinkingLevel: spec.thinkingLevel },
        ...(!spec.stripSampling ? { temperature: 0.1 } : {}),
      };
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig,
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const raw = extractFeudGeminiText(data);
      const parsed = parseFeudGeminiJson(raw);
      const idx = Number(parsed?.matchIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < question.answers.length) {
        const alreadyRevealed = revealedIndices.includes(idx);
        return {
          matched: !alreadyRevealed,
          alreadyRevealed,
          index: idx,
          confidence: 0.9,
          answer: question.answers[idx],
          aiJudged: true,
          model: spec.model,
          reason: parsed.reason || '',
        };
      }
      return { matched: false, index: -1, confidence: 0, alreadyRevealed: false, aiJudged: true, model: spec.model };
    } catch (_) {
      continue;
    }
  }
  return null;
}

/**
 * Live AI Custom Survey Question Generator (Gemini Helium -> Gemini 4 Hydrogen -> Gemini 3.8 Flash) —
 * lets the host type ANY topic ("Our Family", "2026 Viral Memes", "Favorite Holiday Movies")
 * and instantly play a freshly authored Family Feud round!
 */
async function generateCustomQuestionWithAI({ topic, vibe = 'funny teen & adult Christmas party' }) {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is needed to AI-generate custom survey boards.');
  }

  const cleanTopic = String(topic || '').trim().slice(0, 120);
  if (!cleanTopic) throw new Error('Enter a topic first!');

  const prompt = [
    `Create ONE hilarious, authentic Family Feud survey board about: "${cleanTopic}".`,
    `Audience: ${vibe} (PG-13 party humor — witty and relatable for teenagers and adults, safe for family Christmas).`,
    `Return ONLY valid JSON matching this exact schema:`,
    `{`,
    `  "prompt": "Name something ... (short, punchy Family Feud survey prompt)",`,
    `  "hostQuip": "One short cheeky Steve-Harvey style one-liner (under 90 characters)",`,
    `  "answers": [`,
    `    { "text": "Short Answer Label", "points": 32, "aliases": ["synonym1", "synonym2", "slang"] }`,
    `  ]`,
    `}`,
    `Rules:`,
    `- Exactly 6 answers sorted from highest points to lowest points.`,
    `- Points must be positive integers summing to 95-100.`,
    `- Include 3-5 realistic short aliases/synonyms per answer for auto-matching.`,
  ].join('\n');

  let parsed = null;
  let lastStatus = 0;
  for (const spec of FEUD_GEMINI_CREATIVE_CHAIN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const generationConfig = {
        responseMimeType: 'application/json',
        maxOutputTokens: 1536,
        thinkingConfig: { thinkingLevel: spec.thinkingLevel },
        ...(!spec.stripSampling ? { temperature: 0.85 } : {}),
      };
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig,
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        lastStatus = res.status;
        continue;
      }
      const data = await res.json();
      const raw = extractFeudGeminiText(data);
      const candidate = parseFeudGeminiJson(raw);
      if (candidate?.prompt && Array.isArray(candidate.answers) && candidate.answers.length >= 4) {
        parsed = candidate;
        break;
      }
    } catch (_) {
      continue;
    }
  }

  if (!parsed) {
    throw new Error(
      lastStatus
        ? `Gemini AI question forge failed (${lastStatus})`
        : 'AI returned an incomplete survey board — try again!'
    );
  }

  const answers = parsed.answers
    .slice(0, 8)
    .map((a) => ({
      text: String(a.text || '').trim().slice(0, 48),
      points: Math.max(2, Math.min(60, Math.round(Number(a.points) || 10))),
      aliases: Array.isArray(a.aliases) ? a.aliases.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
    }))
    .filter((a) => a.text.length > 0)
    .sort((a, b) => b.points - a.points);

  const rawQuip = String(parsed.hostQuip || 'Survey says…!').trim();
  const safeQuip =
    rawQuip.length <= 160
      ? rawQuip
      : rawQuip.slice(0, 157).replace(/\s+\S*$/, '') + '…';

  return {
    id: `ai-${Date.now().toString(36)}`,
    category: 'custom',
    prompt: String(parsed.prompt).trim().slice(0, 140),
    hostQuip: safeQuip,
    answers,
    aiGenerated: true,
  };
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getQuestionsByCategories(categoryIds = ['all'], excludeIds = new Set(), count = 5) {
  const cats = Array.isArray(categoryIds) && categoryIds.length ? categoryIds : ['all'];
  const useAll = cats.includes('all');
  let pool = MAIN_QUESTIONS.filter((q) => (useAll || cats.includes(q.category)) && !excludeIds.has(q.id));
  if (pool.length < count) {
    pool = MAIN_QUESTIONS.filter((q) => useAll || cats.includes(q.category));
  }
  if (useAll) {
    // Ensure a balanced mix across categories when Party Shuffle is chosen!
    const byCat = {};
    for (const q of shuffle(pool)) {
      if (!byCat[q.category]) byCat[q.category] = [];
      byCat[q.category].push(q);
    }
    const catKeys = shuffle(Object.keys(byCat));
    const picked = [];
    let safety = 0;
    while (picked.length < count && safety < 100) {
      safety++;
      for (const ck of catKeys) {
        if (byCat[ck]?.length && picked.length < count) {
          picked.push(byCat[ck].shift());
        }
      }
    }
    return picked;
  }
  return shuffle(pool).slice(0, count);
}

function getFastMoneyQuestions(excludeIds = new Set(), count = 5) {
  let pool = FAST_MONEY_QUESTIONS.filter((q) => !excludeIds.has(q.id));
  if (pool.length < count) pool = [...FAST_MONEY_QUESTIONS];
  return shuffle(pool).slice(0, count);
}

module.exports = {
  CATEGORIES,
  MAIN_QUESTIONS,
  FAST_MONEY_QUESTIONS,
  matchAnswer,
  judgeGuessWithAI,
  generateCustomQuestionWithAI,
  getQuestionsByCategories,
  getFastMoneyQuestions,
  normalizeText,
};
