const OUTFITS = [
  {
    id: 'ugly-sweater',
    name: 'Ugly Sweater & Sneakers',
    emoji: '🧶',
    badge: 'Holiday Classic',
    preview: '/assets/outfits/ugly-sweater.png',
    prompt:
      'wearing a hilarious chunky hand-knitted red-and-green Christmas ugly sweater covered in colorful wool pompoms, a cute stitched reindeer motif, and tiny festive holiday details, well-fitting dark denim jeans, classic casual low-top sneakers, and NO hat so their natural hair is clearly visible',
  },
  {
    id: 'keep-original',
    name: 'Keep My Photo Outfit',
    emoji: '👕',
    badge: 'As Photographed',
    preview: '/assets/studio-previews/outfit-keep-original.jpg',
    prompt:
      'wearing the exact same everyday clothing, outfit, colors, and footwear seen in their uploaded reference photo — faithfully recreated in handcrafted miniature woven fabric without changing their outfit, and NO added hat so their natural hair stays clearly visible',
  },
  {
    id: 'nashville-cowboy',
    name: 'Nashville Cowboy',
    emoji: '🤠',
    badge: 'Music City',
    preview: '/assets/outfits/nashville-cowboy.png',
    prompt:
      'wearing a festive Nashville Music City Christmas western outfit: a crimson felt cowboy hat with a sprig of holly tucked in the band, a holiday plaid flannel shirt under a cozy shearling-lined fringed suede western vest, shiny gold star belt buckle, denim jeans, stitched red-and-gold holiday cowboy boots, and holding a miniature wooden acoustic guitar',
  },
  {
    id: 'opry-star',
    name: 'Opry Rhinestone Star',
    emoji: '🎸',
    badge: 'Grand Ole Opry',
    preview: '/assets/outfits/opry-star.png',
    prompt:
      'wearing a dazzling 1960s Grand Ole Opry Christmas Nudie-suit style holiday stage outfit: shimmering snow-white and holly-red velvet western jacket embroidered with golden music notes, snowflakes, and rhinestone sparkles, festive scarf tie, tailored trousers or sparkly skirt, festive holiday cowboy boots, and holding a tiny vintage acoustic guitar or chrome microphone',
  },
  {
    id: 'fancy-tux',
    name: 'Fancy Velvet Tux',
    emoji: '🤵',
    badge: 'Holiday Gala',
    preview: '/assets/outfits/fancy-tux.png',
    prompt:
      'wearing a dapper fancy holiday gala emerald green velvet tuxedo jacket with crimson satin lapel trim, crisp white pleated dress shirt, oversized shimmering gold satin bow tie, warm brass buttons, dark tailored trousers, white mittens, and polished black dress shoes',
  },
  {
    id: 'fancy-gown',
    name: 'Fancy Velvet Gown',
    emoji: '👗',
    badge: 'Winter Ball',
    preview: '/assets/outfits/fancy-gown.png',
    prompt:
      'wearing an enchanting crimson red velvet Christmas holiday party gown trimmed with fluffy white faux fur around the collar, cuffs, and puffed skirt hem, a shimmering gold satin waist sash and bow, cozy white tights, white mittens, and shiny gold buckle holiday shoes',
  },
  {
    id: 'elf',
    name: 'North Pole Elf',
    emoji: '🧝',
    badge: 'Toy Workshop',
    preview: '/assets/outfits/elf.png',
    prompt:
      'wearing a classic North Pole toy-workshop elf costume: forest-green wool felt tunic with a jagged crimson scalloped collar tipped with tiny gleaming brass jingle bells, wide leather belt with big gold buckle, candy-cane red-and-white striped tights, green mittens, and curled-toe red felt elf boots with jingle bells',
  },
  {
    id: 'gingerbread',
    name: 'Gingerbread Baker',
    emoji: '🍪',
    badge: 'Fresh Baked',
    preview: '/assets/outfits/gingerbread.png',
    prompt:
      'wearing an adorable plush baked-gingerbread felt holiday costume decorated with thick piped white royal-icing zig-zags, glossy colorful gumdrop buttons, a peppermint swirl bow tie, cute icing-trimmed snow boots, and holding a tiny frosted Christmas cookie',
  },
  {
    id: 'cozy-pjs',
    name: 'Cocoa & Candy PJs',
    emoji: '☕',
    badge: 'Fireside Cozy',
    preview: '/assets/outfits/cozy-pjs.png',
    prompt:
      'wearing cozy red-and-white candy-cane striped flannel Christmas pajamas with big wooden buttons, fuzzy plush Rudolph reindeer slippers, and holding a tiny steaming ceramic holiday mug of hot cocoa topped with fluffy marshmallows',
  },
  {
    id: 'snowman',
    name: 'Frosty Snowman',
    emoji: '⛄',
    badge: '1969 Classic',
    preview: '/assets/outfits/snowman.png',
    prompt:
      'wearing a plump fluffy white wool-felt snowman winter costume with a bright knitted red-and-green striped scarf, three shiny coal buttons, cozy red mittens, Frosty-style black silk top hat with holly, and tiny black winter boots',
  },
];

// Dedicated Rankin/Bass Felt & Yarn Outfits for Dogs, Cats & Pets!
const PET_OUTFITS = [
  {
    id: 'pet-ugly-sweater',
    name: 'Dog Ugly Sweater',
    emoji: '🧶',
    badge: 'Cozy Knit Pup',
    preview: '/assets/studio-previews/pet-outfit-pet-ugly-sweater.jpg',
    prompt:
      'wearing an adorable chunky hand-knitted red-and-green Christmas ugly dog sweater covered in tiny colorful felt pompoms, stitched snowflakes, and miniature glowing fairy lights, plus a festive striped knit collar scarf',
  },
  {
    id: 'pet-nashville',
    name: 'Nashville Cowboy Pup',
    emoji: '🤠',
    badge: 'Music City Dog',
    preview: '/assets/studio-previews/pet-outfit-pet-nashville.jpg',
    prompt:
      'wearing a festive Nashville Music City Christmas western dog outfit: a bright red holly-printed paisley western bandana tied around its neck, a tiny jaunty felt cowboy hat perched cutely between its ears, and a leather collar with tiny gleaming brass jingle bells',
  },
  {
    id: 'pet-rudolph',
    name: 'Rudolph Reindeer Pup',
    emoji: '🦌',
    badge: 'Glowing Nose',
    preview: '/assets/studio-previews/pet-outfit-pet-rudolph.jpg',
    prompt:
      'wearing cute fuzzy brown felt reindeer antlers decorated with holly and miniature brass jingle bells perched between its ears, a cute glowing bright red Rudolph nose, and a cozy red-and-green knitted winter scarf',
  },
  {
    id: 'pet-santa',
    name: "Santa's Little Pup",
    emoji: '🎅',
    badge: 'Velvet Coat',
    preview: '/assets/studio-previews/pet-outfit-pet-santa.jpg',
    prompt:
      'wearing a plush crimson velvet Santa Claus pet coat trimmed with fluffy white faux fur and a tiny tilted velvet Santa hat with a white wool pom-pom perched on its head',
  },
  {
    id: 'pet-fancy',
    name: 'Holiday Gala Bowtie',
    emoji: '🎀',
    badge: 'Very Good Dog',
    preview: '/assets/studio-previews/pet-outfit-pet-fancy.jpg',
    prompt:
      'wearing a dapper emerald green velvet holiday waistcoat with a big shimmering gold satin bow tie and festive holly sprig pinned to the collar',
  },
  {
    id: 'pet-elf',
    name: 'Workshop Elf Pup',
    emoji: '🧝',
    badge: 'Jingle Bells',
    preview: '/assets/studio-previews/pet-outfit-pet-elf.jpg',
    prompt:
      'wearing a classic North Pole elf felt collar with red scalloped points tipped with tiny brass jingle bells, a green felt holiday vest, and a tiny jaunty pointed elf cap',
  },
  {
    id: 'pet-gingerbread',
    name: 'Gingerbread Pup',
    emoji: '🍪',
    badge: 'Sweet Cookie',
    preview: '/assets/studio-previews/pet-outfit-pet-gingerbread.jpg',
    prompt:
      'wearing a cozy cinnamon-brown gingerbread felt pet sweater decorated with white piped frosting zig-zags, colorful gumdrop felt buttons, and a red-and-white peppermint bow tie',
  },
  {
    id: 'pet-natural',
    name: 'Natural Coat (No Outfit)',
    emoji: '🐾',
    badge: 'Just Your Pup',
    preview: '/assets/studio-previews/pet-outfit-pet-natural.jpg',
    prompt:
      'completely natural with NO clothing, NO sweater, NO vest, NO scarf, NO collar, NO bowtie, NO hat, and NO costume — pure authentic natural coat, markings, paws, tail, and joyful expression',
  },
];

const PROPS = [
  { id: 'auto', name: 'Outfit Match', emoji: '✨', prompt: '' },
  { id: 'santa-hat', name: 'Santa Hat', emoji: '🎅', prompt: 'wearing a plush crimson velvet Santa hat with fluffy white trim and pom-pom' },
  { id: 'rudolph', name: 'Rudolph Antlers', emoji: '🦌', prompt: 'wearing fuzzy felt Rudolph reindeer antlers with holly and jingle bells plus a cute glowing bright red nose' },
  { id: 'frosty-hat', name: "Frosty's Top Hat", emoji: '🎩', prompt: "wearing Frosty the Snowman's jaunty black wool-felt magician top hat with red ribbon and holly" },
  { id: 'guitar', name: 'Nashville Guitar', emoji: '🎸', prompt: 'happily strumming a charming miniature wooden Nashville acoustic guitar with a festive red strap' },
  { id: 'crown', name: 'Holiday Crown', emoji: '👑', prompt: 'wearing a handcrafted vintage golden felt holiday crown trimmed with holly berries' },
  { id: 'beanie', name: 'Snowflake Beanie', emoji: '🧶', prompt: 'wearing a chunky knitted Nordic snowflake winter beanie with a big fluffy white yarn pom-pom' },
  { id: 'cocoa', name: 'Hot Cocoa Mug', emoji: '☕', prompt: 'holding a warm holiday mug of hot cocoa overflowing with fluffy miniature marshmallows' },
];

const PET_PROPS = [
  { id: 'auto', name: 'Outfit Match', emoji: '✨', prompt: '' },
  { id: 'pet-bone', name: 'Candy-Cane Bone', emoji: '🦴', prompt: 'happily holding a festive red-and-white peppermint candy-cane shaped dog treat bone' },
  { id: 'pet-antlers', name: 'Reindeer Antlers', emoji: '🦌', prompt: 'wearing cute fuzzy felt reindeer antlers with tiny brass jingle bells' },
  { id: 'pet-santa', name: 'Mini Santa Hat', emoji: '🎅', prompt: 'wearing a tiny jaunty red velvet Santa hat perched between its ears' },
  { id: 'pet-guitar', name: 'Tiny Guitar', emoji: '🎸', prompt: 'with a tiny wooden Nashville acoustic guitar slung playfully on a red ribbon strap' },
  { id: 'pet-bells', name: 'Jingle Collar', emoji: '🔔', prompt: 'wearing a shiny crimson holiday collar lined with glowing golden sleigh bells' },
];

const STYLES = [
  {
    id: 'mix',
    emoji: '🎄',
    badge: 'Classic Featured',
    featured: true,
    name: 'Rudolph × Frosty Mix',
    desc: '1964 felt & clay stop-motion + 1969 storybook warmth',
    previewPerson: '/assets/studio-previews/style-mix-person.jpg',
    previewPet: '/assets/studio-previews/style-mix-pet.jpg',
    prompt:
      '1964 Rankin/Bass stop-motion miniature handcrafted wool-felt and warm clay puppet blended with charming 1969 Frosty the Snowman storybook holiday animation warmth',
    personPrompt:
      'iconic 1964 Rankin/Bass stop-motion handcrafted wool-felt and warm clay holiday figurine blended with 1969 Frosty the Snowman storybook warmth, rosy winter cheeks, cozy knitted fabrics, and expressive glossy eyes',
    petPrompt:
      'iconic 1964 Rankin/Bass stop-motion miniature handcrafted needle-felted wool and warm clay pet figurine with tactile wool fur texture, glossy endearing button eyes, and charming storybook warmth',
    videoStyleCue: '1964 Rankin/Bass stop-motion claymation Christmas television special with charming 12fps handcrafted felt-and-clay warmth',
  },
  {
    id: 'pixar-3d',
    emoji: '✨',
    badge: '3D Cinema',
    name: '3D Animated Movie Star',
    desc: 'Modern 3D holiday cinema glow, lush knitwear & sparkling eyes',
    previewPerson: '/assets/studio-previews/style-pixar-3d-person.jpg',
    previewPet: '/assets/studio-previews/style-pixar-3d-pet.jpg',
    prompt:
      'modern 3D animated holiday feature-film character (warm subsurface-scattering glow, sparkling expressive eyes, groomed glossy hair, and hyper-detailed cozy winter knitwear)',
    personPrompt:
      'irresistibly charming modern 3D animated holiday feature-film lead character (soft luminous subsurface-scattering skin glow, sparkling expressive eyes, flattering sculpted glossy hair strands, hyper-detailed woven winter knitwear, warm golden rim lighting)',
    petPrompt:
      'irresistibly adorable modern 3D animated holiday feature-film pet star (lush soft sculpted fur strands, huge sparkling expressive puppy eyes, wet glossy nose, warm golden holiday cinema rim lighting)',
    videoStyleCue: 'modern 3D animated holiday feature film shot with lush cinematic lighting, expressive animation, and soft holiday bokeh',
  },
  {
    id: 'plush-toy',
    emoji: '🧸',
    badge: 'Cozy Plush',
    name: 'Handmade Cozy Plushie',
    desc: 'Stitched boutique sherpa & wool stuffed toy — adorable for all!',
    previewPerson: '/assets/studio-previews/style-plush-toy-person.jpg',
    previewPet: '/assets/studio-previews/style-plush-toy-pet.jpg',
    prompt:
      'handmade boutique collectible holiday plushie toy (soft sherpa fleece, glossy black safety-button eyes, embroidered happy smile, rosy felt cheeks, cozy yarn hair, visible artisan hand-stitching)',
    personPrompt:
      'irresistibly huggable handmade boutique collectible holiday plushie doll (soft cream sherpa fleece face, cute glossy black safety-button eyes, warm embroidered smile, rosy blush felt cheeks, soft yarn hair matching their real hair, fully dressed head-to-toe in plush knitted holiday top, cozy plush pants or skirt, and stitched felt boots)',
    petPrompt:
      'irresistibly huggable handmade boutique collectible holiday plushie stuffed pet (ultra-soft shaggy sherpa fleece fur matching their real breed and coat markings, cute embroidered stitched nose, glossy black safety-button eyes, floppy stitched ears, cozy visible hand-stitching)',
    videoStyleCue: 'adorable tactile handmade stuffed plushie toy coming alive in cozy stop-motion holiday magic with soft fleece texture and warm lights',
  },
  {
    id: 'ghibli-storybook',
    emoji: '🎨',
    badge: 'Storybook Art',
    name: 'Cozy Storybook Watercolor',
    desc: 'Warm hand-painted watercolor & ink holiday magic',
    previewPerson: '/assets/studio-previews/style-ghibli-storybook-person.jpg',
    previewPet: '/assets/studio-previews/style-ghibli-storybook-pet.jpg',
    prompt:
      'enchanting hand-painted watercolor holiday storybook character with delicate warm ink outlines, luminous pastel gouache brushwork, and soft golden lantern glow',
    personPrompt:
      'enchanting hand-painted cozy watercolor holiday storybook portrait character: delicate warm hand-inked outlines, luminous pastel gouache and watercolor shading, flattering warm eyes, gentle rosy winter cheeks, soft golden lantern glow',
    petPrompt:
      'enchanting hand-painted cozy watercolor holiday storybook animated pet: expressive warm hand-inked linework, luminous watercolor and gouache brushwork, sparkling joyful eyes, fluffy painted coat matching their exact breed and markings',
    videoStyleCue: 'lush hand-painted watercolor holiday storybook film shot with dreamy lantern glow and drifting painted snowflakes',
  },
  {
    id: 'rudolph',
    emoji: '🦌',
    badge: '1960s Classic',
    name: '1964 Stop-Motion Clay',
    desc: 'Tactile wool felt, yarn knits, miniature diorama toy',
    previewPerson: '/assets/studio-previews/style-rudolph-person.jpg',
    previewPet: '/assets/studio-previews/style-rudolph-pet.jpg',
    prompt:
      'authentic 1964 Rankin/Bass Rudolph the Red-Nosed Reindeer stop-motion handcrafted polymer clay and fuzzy wool-felt miniature holiday puppet with tactile yarn stitching and rosy painted cheeks',
    personPrompt:
      'authentic 1964 Rankin/Bass Rudolph the Red-Nosed Reindeer stop-motion handcrafted polymer clay and fuzzy wool-felt miniature holiday puppet with tactile yarn stitching, rosy painted cheeks, and glossy miniature doll eyes',
    petPrompt:
      'authentic 1964 Rankin/Bass Rudolph stop-motion handcrafted polymer clay and fuzzy needle-felted wool miniature pet figurine with tactile felt coat, glossy button eyes, and charming diorama craft',
    videoStyleCue: 'authentic 1964 Rankin/Bass Rudolph stop-motion miniature polymer clay and wool-felt television special with nostalgic 12fps animation',
  },
  {
    id: 'frosty',
    emoji: '⛄',
    badge: '1960s Classic',
    name: '1969 Frosty Cartoon',
    desc: 'Hand-painted gouache & classic ink-and-paint cel art',
    previewPerson: '/assets/studio-previews/style-frosty-person.jpg',
    previewPet: '/assets/studio-previews/style-frosty-pet.jpg',
    prompt:
      'nostalgic 1969 Frosty the Snowman classic hand-painted cel-animation holiday cartoon character with warm ink outlines, soft gouache storybook coloring, and joyful expressive eyes',
    personPrompt:
      'nostalgic 1969 Frosty the Snowman classic hand-painted cel-animation holiday cartoon character with warm clean ink outlines, soft retro gouache storybook coloring, rosy cheeks, and joyful expressive eyes',
    petPrompt:
      'nostalgic 1969 Frosty the Snowman classic hand-painted cel-animation holiday cartoon pet with clean ink outlines, soft vintage gouache coloring, expressive joyful eyes, and bouncy cartoon charm',
    videoStyleCue: 'classic 1969 Frosty the Snowman hand-painted cel-animation Christmas special with warm vintage gouache textures',
  },
];

// Native 9:16 Vertical Holiday Reels & Stories Presets!
const REEL_VIBES = [
  {
    id: 'cozy-hearth',
    name: 'Cozy Hearth Macro',
    emoji: '🔥',
    featured: true,
    desc: '9:16 warm firelight hearth & twinkling evergreen cinema',
    backdrop: 'interior',
    requiresVoice: false,
    personPrompt:
      'Vertical 9:16 cozy stop-motion holiday cinema reel inside a warm glowing gingerbread hearth cottage: this charming holiday character stands beside twinkling evergreen garlands and golden firelight, giving a warm smile, gentle head turn, soft blink, and friendly wave as snow drifts peacefully outside the frosted window. Cozy acoustic holiday guitar and soft fireplace crackle.',
    petPrompt:
      'Vertical 9:16 cozy stop-motion holiday cinema reel inside a warm glowing gingerbread hearth cottage: this adorable holiday pet sits beside twinkling garlands and golden firelight, tilting its head curiously, perking its ears, wagging its tail happily, and blinking sparkling eyes as snow drifts outside the frosted window. Warm acoustic holiday guitar and soft fireplace crackle.',
  },
  {
    id: 'nashville-dance',
    name: 'Nashville Dance Reel',
    emoji: '🎸',
    desc: '9:16 upbeat Opry holiday groove & music',
    backdrop: 'nashville',
    requiresVoice: false,
    personPrompt:
      'Vertical 9:16 viral holiday TikTok and Instagram Reel shot in snowy North Pole Nashville: this charming character bursts into an upbeat joyful holiday dance bounce and happy wave to the camera as sparkling snow swirls and golden North Pole Opry marquee bulbs twinkle behind them. Upbeat synchronized Nashville acoustic holiday guitar and jingling sleigh-bells soundtrack.',
    petPrompt:
      'Vertical 9:16 viral holiday TikTok and Instagram Reel shot in snowy North Pole Nashville: this adorable dressed-up pet bounces excitedly to upbeat Nashville Christmas music, wagging its tail enthusiastically and giving a super cute joyful paw wave and playful holiday bark toward the camera as snow swirls and Broadway lights sparkle behind it. Synchronized upbeat festive Nashville acoustic holiday jingle with jingle bells and happy puppy woof.',
  },
  {
    id: 'talking-story',
    name: 'Talking / Barking Story',
    emoji: '🎤',
    desc: '9:16 vertical lip-sync with YOUR real voice or bark!',
    backdrop: 'nashville',
    requiresVoice: true,
    personPrompt: '',
    petPrompt: '',
  },
  {
    id: 'snowglobe-aesthetic',
    name: 'Cozy Snowglobe Vibe',
    emoji: '❄️',
    desc: '9:16 dreamy slow-mo snowfall & twinkling bokeh',
    backdrop: 'village',
    requiresVoice: false,
    personPrompt:
      'Vertical 9:16 dreamy aesthetic Instagram Reel and holiday story shot in cozy Gingerbread Lane: gentle cinematic push-in as this radiant holiday character smiles warmly, blinks softly, tilts their head with wonder, and reaches up to catch a glowing snowflake while warm golden window lights and soft bokeh shimmer behind them. Cozy magical holiday music-box chimes, soft acoustic sleigh bells, and gentle winter wind.',
    petPrompt:
      'Vertical 9:16 dreamy aesthetic Instagram Reel and holiday story shot in cozy Gingerbread Lane: gentle cinematic push-in as this irresistibly cute holiday pet tilts its head inquisitively, blinks its bright sparkling eyes, wags its fluffy tail, and looks up happily at drifting snowflakes under warm glowing gingerbread cottage lights. Cozy magical holiday music-box melody and gentle sleigh bells.',
  },
  {
    id: 'broadway-strut',
    name: 'Holiday Star Reveal',
    emoji: '🤠',
    desc: '9:16 main-character spotlight strut & golden sparks',
    backdrop: 'ranch',
    requiresVoice: false,
    personPrompt:
      'Vertical 9:16 festive main-character reveal TikTok and Instagram Reel under twinkling North Pole Nashville holiday lights: dynamic cinematic reveal as this star holiday character strikes a confident joyful pose, gives a playful spin and big cheerful wave while golden sparkles and snowflakes dance through the winter air. Lively festive holiday brass fanfare, cheerful Nashville acoustic strum, and sleigh bells.',
    petPrompt:
      'Vertical 9:16 festive main-character pet star reveal TikTok and Instagram Reel under twinkling North Pole Nashville holiday lights: this adorable proud holiday pup strikes a super-cute hero pose, hops joyfully in the fluffy snow, perks its ears, and gives a cheerful bark while golden sparkles and snowflakes swirl around it. Lively festive Nashville holiday jingle, cheerful sleigh bells, and playful pup bark.',
  },
];

const BUILTIN_DISTRICTS = [
  {
    id: 'gingerbread',
    index: 0,
    name: 'Gingerbread Lane',
    shortName: 'Gingerbread Lane',
    emoji: '🏠',
    image: '/assets/scenes/village.jpg',
    trackKey: 'gingerbread',
    builtin: true,
    isVillage: true,
    zones: [
      { id: 'courtyard', name: 'Snowy Courtyard', emoji: '⛄', localXMin: 18, localXMax: 37, yMin: 78, yMax: 90 },
      { id: 'porch', name: 'Gingerbread Porch', emoji: '🏠', localXMin: 51, localXMax: 63, yMin: 71, yMax: 79 },
      { id: 'pond', name: 'Skating Pond', emoji: '⛸️', localXMin: 64, localXMax: 80, yMin: 74, yMax: 84 },
      { id: 'tree', name: 'Christmas Tree', emoji: '🎄', localXMin: 67, localXMax: 80, yMin: 64, yMax: 73 },
      { id: 'lane', name: 'Candy-Cane Lane', emoji: '🍬', localXMin: 10, localXMax: 27, yMin: 70, yMax: 83 },
    ],
  },
  {
    id: 'nashville',
    index: 1,
    name: 'Honky-Tonk Holiday Square',
    shortName: 'North Pole Opry',
    emoji: '🎸',
    image: '/assets/scenes/nashville.jpg',
    trackKey: 'nashville',
    builtin: true,
    isVillage: true,
    zones: [
      { id: 'opry-stage', name: 'North Pole Opry Stage', emoji: '🎤', localXMin: 71, localXMax: 89, yMin: 70, yMax: 76 },
      { id: 'broadway', name: 'Holiday Broadway', emoji: '🎸', localXMin: 18, localXMax: 62, yMin: 76, yMax: 89 },
      { id: 'marquee', name: 'Opry Marquee', emoji: '✨', localXMin: 38, localXMax: 58, yMin: 69, yMax: 76 },
      { id: 'boot-steps', name: 'Stage Front', emoji: '🤠', localXMin: 64, localXMax: 90, yMin: 81, yMax: 90 },
    ],
  },
  {
    id: 'ranch',
    index: 2,
    name: 'Starlight Reindeer Barn',
    shortName: 'Reindeer Barn',
    emoji: '🛷',
    image: '/assets/scenes/ranch.jpg',
    trackKey: 'nashville',
    builtin: true,
    isVillage: true,
    interiors: [
      {
        id: 'reindeer-barn-interior',
        name: 'Starlight Reindeer Stalls',
        shortName: 'Reindeer Stalls',
        emoji: '🦌',
        image: '/assets/scenes/reindeer-barn-interior.jpg',
        doorX: 64,
        doorY: 44,
        doorW: 7.5,
        doorH: 15,
        doorLabel: '🚪 Step Inside the Reindeer Barn!',
        exitLabel: '❄️ Step Outside to Starlight Hill',
        ambientKind: 'hearth',
        trackKey: 'cozy-hearth-lullaby',
        hasMemoryWall: true,
        hotspots: [
          {
            x: 41,
            y: 34,
            w: 20,
            h: 28,
            sfx: 'sleigh',
            label: '🛷 Inspect Santa’s Polished Sleigh',
            banner: '🛷 Santa’s crimson sleigh is waxed, gleaming, and ready for Christmas Eve takeoff! ✨',
          },
          {
            x: 3,
            y: 52,
            w: 24,
            h: 32,
            sfx: 'arrival',
            label: '🥕 Feed Carrots & Apples to the Reindeer',
            banner: '🦌 Crunch! Dasher, Dancer, and Rudolph love the crisp Christmas Eve carrots! 🥕✨',
          },
          {
            x: 70,
            y: 55,
            w: 14,
            h: 22,
            sfx: 'cocoa-pour',
            label: '🍎 Pour Spiced Barn Cider',
            banner: '🍎 Ladling piping-hot cinnamon cider straight from the copper barn cauldron! ✨',
          },
        ],
      },
    ],
    zones: [
      { id: 'sled-hill', name: 'Sledding Hill', emoji: '🛷', localXMin: 12, localXMax: 36, yMin: 74, yMax: 88 },
      { id: 'cocoa-wagon', name: 'Hot Cocoa Wagon', emoji: '☕', localXMin: 35, localXMax: 56, yMin: 73, yMax: 85 },
      { id: 'barn-yard', name: 'Reindeer Barn', emoji: '🦌', localXMin: 56, localXMax: 84, yMin: 73, yMax: 88 },
    ],
  },
  {
    id: 'workshop',
    index: 3,
    name: "Santa's Toy Workshop",
    shortName: "Santa's Workshop",
    emoji: '🎅',
    image: '/assets/scenes/workshop.jpg',
    trackKey: 'workshop-clockwork',
    builtin: true,
    isVillage: true,
    interiors: [
      {
        id: 'workshop-floor',
        name: "Santa's Toy Workshop Floor",
        shortName: 'Workshop Floor',
        emoji: '🧸',
        image: '/assets/scenes/workshop-interior.jpg',
        doorX: 46,
        doorY: 53,
        doorW: 9,
        doorH: 22,
        doorLabel: "🚪 Step Inside Santa's Toy Workshop!",
        exitLabel: "❄️ Step Outside to Santa's Workshop",
        ambientKind: 'workshop',
        trackKey: 'workshop-clockwork',
        hasMemoryWall: true,
        hotspots: [
          {
            x: 4,
            y: 54,
            w: 12,
            h: 28,
            sfx: 'fire-crackle',
            label: '🔥 Warm Up by the Wood Stove',
            banner: '🔥 The cast-iron workshop stove crackles warmly while the elves finish painting toys!',
          },
          {
            x: 20,
            y: 28,
            w: 22,
            h: 16,
            sfx: 'train-whistle',
            label: '🚂 Wind Up the Wooden Toy Train',
            banner: '🚂 Choo-choo! The hand-carved wooden train and rocking horse come to life on the shelf! ✨',
          },
          {
            x: 20,
            y: 50,
            w: 24,
            h: 22,
            sfx: 'arrival',
            label: '🔨 Master Toymaker’s Workbench',
            banner: '🔨 Fresh cedar shavings and brass hand tools — Santa’s finest handcrafted toys are made right here!',
          },
          {
            x: 68,
            y: 30,
            w: 24,
            h: 42,
            sfx: 'gift',
            label: '🎁 Inspect the Nutcrackers & Gifts',
            banner: '🎁 Stacked high with ribbon-wrapped presents and painted wooden nutcrackers ready for the sleigh! ✨',
          },
        ],
      },
    ],
    zones: [
      { id: 'workshop-lane', name: 'Workshop Cobblestones', emoji: '🧸', localXMin: 14, localXMax: 38, yMin: 75, yMax: 90 },
      { id: 'workshop-steps', name: 'Toy Shop Steps', emoji: '🎅', localXMin: 40, localXMax: 60, yMin: 75, yMax: 89 },
      { id: 'workshop-window', name: 'Train Window Display', emoji: '🎁', localXMin: 62, localXMax: 86, yMin: 75, yMax: 90 },
    ],
  },
  {
    id: 'express',
    index: 4,
    name: 'North Pole Express Depot',
    shortName: 'North Pole Express',
    emoji: '🚂',
    image: '/assets/scenes/express.jpg',
    trackKey: 'vintage-1964',
    builtin: true,
    isVillage: true,
    interiors: [
      {
        id: 'express-railcar-interior',
        name: 'North Pole Express Cocoa Car',
        shortName: 'Express Cocoa Car',
        emoji: '🚂',
        image: '/assets/scenes/express-railcar-interior.jpg',
        doorX: 83,
        doorY: 46,
        doorW: 15,
        doorH: 17,
        doorLabel: '🚂 Step Aboard the Express Cocoa Car!',
        exitLabel: '❄️ Step Back onto the Station Platform',
        ambientKind: 'hearth',
        trackKey: 'cozy-hearth-lullaby',
        hasMemoryWall: true,
        hotspots: [
          {
            x: 46,
            y: 42,
            w: 12,
            h: 26,
            sfx: 'cocoa-pour',
            label: '☕ Serve Cocoa from the Brass Trolley',
            banner: '☕ Steaming marshmallow hot chocolate rolling down the crimson velvet aisle! ✨',
          },
          {
            x: 68,
            y: 55,
            w: 15,
            h: 17,
            sfx: 'train-whistle',
            label: '🔔 Ring the Conductor’s Brass Bell',
            banner: '🚂 ALL ABOARD! Next stop: Gingerbread Lane, Starlight Rink & Alpine Chalet! 🔔✨',
          },
          {
            x: 2,
            y: 22,
            w: 16,
            h: 42,
            sfx: 'sleigh',
            label: '🌲 Watch the Midnight Pines Glide By',
            banner: '❄️ Starry northern pines sparkle outside the frosted Pullman train windows! ✨',
          },
        ],
      },
    ],
    zones: [
      { id: 'depot-platform', name: 'Station Platform', emoji: '🧳', localXMin: 14, localXMax: 42, yMin: 76, yMax: 90 },
      { id: 'express-tracks', name: 'Locomotive Plaza', emoji: '🚂', localXMin: 44, localXMax: 72, yMin: 76, yMax: 90 },
      { id: 'express-pines', name: 'Ticket Lanterns', emoji: '🎟️', localXMin: 72, localXMax: 88, yMin: 76, yMax: 89 },
    ],
  },
  {
    id: 'rink',
    index: 5,
    name: 'Starlight Frozen Pond',
    shortName: 'Starlight Rink',
    emoji: '⛸️',
    image: '/assets/scenes/rink.jpg',
    trackKey: 'starlight-ice-waltz',
    builtin: true,
    isVillage: true,
    zones: [
      { id: 'cocoa-booth', name: 'Hot Cocoa Stand', emoji: '☕', localXMin: 12, localXMax: 34, yMin: 74, yMax: 88 },
      { id: 'frozen-rink', name: 'Center Ice Rink', emoji: '⛸️', localXMin: 36, localXMax: 68, yMin: 74, yMax: 89 },
      { id: 'stone-bridge', name: 'Snowy Footbridge', emoji: '❄️', localXMin: 70, localXMax: 88, yMin: 74, yMax: 88 },
    ],
  },
  {
    id: 'chalet',
    index: 6,
    name: 'Alpine Cocoa Chalet',
    shortName: 'Alpine Chalet',
    emoji: '🏔️',
    image: '/assets/scenes/chalet.jpg',
    trackKey: 'alpine-cocoa-lounge',
    builtin: true,
    isVillage: true,
    interiors: [
      {
        id: 'chalet-lounge',
        name: 'Fireside Cocoa Lounge',
        shortName: 'Cocoa Lounge',
        emoji: '☕',
        image: '/assets/scenes/chalet-interior.jpg',
        doorX: 43,
        doorY: 52,
        doorW: 9,
        doorH: 21,
        doorLabel: '🚪 Step Inside Fireside Cocoa Lounge!',
        exitLabel: '❄️ Step Outside to Alpine Chalet',
        ambientKind: 'hearth',
        trackKey: 'alpine-cocoa-lounge',
        hasMemoryWall: true,
        hotspots: [
          {
            x: 13,
            y: 36,
            w: 22,
            h: 36,
            sfx: 'fire-crackle',
            label: '🔥 Stoke the Alpine Stone Hearth',
            banner: '🔥 Warm mountain embers glow beneath the knitted holiday stockings! ✨',
          },
          {
            x: 40,
            y: 56,
            w: 20,
            h: 20,
            sfx: 'cocoa-pour',
            label: '☕ Marshmallow Cocoa & Cookies',
            banner: '☕ Pull up a stool for steaming marshmallow hot cocoa and frosted sugar cookies! 🍪',
          },
          {
            x: 58,
            y: 20,
            w: 18,
            h: 48,
            sfx: 'tree',
            label: '🎄 Twinkle the Alpine Christmas Tree',
            banner: '🎄 Golden starlight sparkles across the snowy Alpine Chalet tree! ✨',
          },
        ],
      },
    ],
    zones: [
      { id: 'chalet-path', name: 'Alpine Snow Path', emoji: '⛷️', localXMin: 14, localXMax: 38, yMin: 75, yMax: 90 },
      { id: 'chalet-porch', name: 'Chalet Porch Steps', emoji: '🏔️', localXMin: 40, localXMax: 62, yMin: 76, yMax: 89 },
      { id: 'chalet-skis', name: 'Ski Rack Courtyard', emoji: '☕', localXMin: 64, localXMax: 86, yMin: 75, yMax: 90 },
    ],
  },
  {
    id: 'hoboken',
    index: 7,
    name: 'Christmas in Hoboken, NJ',
    shortName: 'Hoboken, NJ',
    emoji: '🏙️',
    image: '/assets/scenes/hoboken.jpg',
    trackKey: 'hoboken',
    builtin: true,
    isVillage: false,
    interiors: [
      {
        id: 'hoboken-bakery-interior',
        name: 'Washington Street Christmas Bakery',
        shortName: 'Hoboken Bakery',
        emoji: '🥐',
        image: '/assets/scenes/hoboken-bakery-interior.jpg',
        doorX: 39.5,
        doorY: 54,
        doorW: 6.5,
        doorH: 18,
        doorLabel: '🥐 Step Inside the Hoboken Corner Bakery!',
        exitLabel: '❄️ Step Back onto Washington Street',
        ambientKind: 'hearth',
        trackKey: 'hoboken-cozy',
        hasMemoryWall: true,
        hotspots: [
          {
            x: 2,
            y: 44,
            w: 38,
            h: 38,
            sfx: 'gift',
            label: '🥐 Fresh Cannoli & Rainbow Cookies',
            banner: '🥐 Tying up a red-and-white bakery box packed with fresh Hoboken cannoli & rainbow cookies! ✨',
          },
          {
            x: 41,
            y: 35,
            w: 11,
            h: 20,
            sfx: 'cocoa-pour',
            label: '☕ Pull a Hot Espresso & Cocoa',
            banner: '☕ Steaming brass espresso and rich hot chocolate warming up Washington Street! ✨',
          },
          {
            x: 63,
            y: 34,
            w: 18,
            h: 26,
            sfx: 'tree',
            label: '🗽 Empire State Window View',
            banner: '🗽 Look across the snowy Hudson — the Empire State Building is lit red and green for Christmas! ✨',
          },
        ],
      },
    ],
    zones: [
      { id: 'washington-st', name: 'Washington St. Stoops', emoji: '🏘️', localXMin: 12, localXMax: 42, yMin: 74, yMax: 88 },
      { id: 'hoboken-bakery', name: 'Hoboken Bakery Corner', emoji: '🥐', localXMin: 42, localXMax: 68, yMin: 74, yMax: 88 },
      { id: 'hudson-pier', name: 'Hudson Skyline Pier', emoji: '🗽', localXMin: 68, localXMax: 92, yMin: 74, yMax: 88 },
    ],
  },
];

const QUICK_PHRASES = [
  'Merry Christmas, y’all! 🎄',
  'Yeehaw! Ho Ho Ho! 🤠🎅',
  'Meet me at the Opry Stage! 🎸',
  'Snowball fight! ❄️',
  'Pass the gingerbread! 🍪',
  'All aboard the Express! 🚂',
  'Hot cocoa time! ☕',
  'My nose is glowing! 🔴',
];

const PET_PHRASES = [
  'WOOF! Merry Christmas! 🐾',
  'Where are the cookies?! 🦴',
  "I'm on the Nice List! 😇",
  'Snowball fetch!! ❄️',
  "Barkin' at the Opry! 🎸",
  'Give me belly rubs! 🎄',
];

const VOICE_PROMPTS = [
  '“Merry Christmas, everyone! Welcome to our Holiday World!”',
  '“Ho! Ho! Ho! Meet me at the North Pole Opry!”',
  '“Jingle bells, jingle bells, jingle all the way!”',
  '“Hey Santa, pass the gingerbread cookies!”',
  '🐾 For dogs: Hold the phone near your pup to record a happy bark!',
];

function rebaseZonesToIndex(zones, idx) {
  const base = idx * 100;
  return zones.map((z) => {
    const lxMin = typeof z.localXMin === 'number' ? z.localXMin : Math.max(8, Math.min(82, Number(z.xMin || 12) % 100));
    const rawMax = typeof z.localXMax === 'number' ? z.localXMax : Number(z.xMax || 88) % 100;
    const lxMax = rawMax > lxMin ? rawMax : Math.min(92, lxMin + 24);
    return {
      ...z,
      xMin: base + lxMin,
      xMax: base + lxMax,
    };
  });
}

function getDistrictsForVillage(villageState) {
  const builtins = [...BUILTIN_DISTRICTS];
  const customs = Array.isArray(villageState?.customDistricts) ? villageState.customDistricts : [];
  return [...builtins, ...customs].map((d, idx) => ({
    ...d,
    index: idx,
    zones: d.zones
      ? rebaseZonesToIndex(d.zones, idx)
      : buildDefaultZonesForDistrict(d.id, d.shortName || d.name, d.emoji || '✨', idx),
  }));
}

function buildDefaultZonesForDistrict(id, name, emoji, index) {
  const base = index * 100;
  return [
    { id: `${id}-left`, name: `${name} West`, emoji, xMin: base + 12, xMax: base + 36, yMin: 72, yMax: 88 },
    { id: `${id}-center`, name: `${name} Plaza`, emoji, xMin: base + 38, xMax: base + 64, yMin: 73, yMax: 89 },
    { id: `${id}-right`, name: `${name} East`, emoji, xMin: base + 66, xMax: base + 88, yMin: 72, yMax: 88 },
  ];
}

function getAllZonesForVillage(villageState) {
  return getDistrictsForVillage(villageState).flatMap((d) =>
    d.zones.map((z) => ({ ...z, districtId: d.id, districtIndex: d.index, districtName: d.shortName || d.name }))
  );
}

function getOutfit(id, subjectType = 'person') {
  if (subjectType === 'pet') {
    return PET_OUTFITS.find((o) => o.id === id) || OUTFITS.find((o) => o.id === id) || PET_OUTFITS[0];
  }
  return OUTFITS.find((o) => o.id === id) || PET_OUTFITS.find((o) => o.id === id) || OUTFITS[0];
}

function getProp(id, subjectType = 'person') {
  if (subjectType === 'pet') {
    return PET_PROPS.find((p) => p.id === id) || PROPS.find((p) => p.id === id) || PET_PROPS[0];
  }
  return PROPS.find((p) => p.id === id) || PET_PROPS.find((p) => p.id === id) || PROPS[0];
}

function getStyle(id) {
  return STYLES.find((s) => s.id === id) || STYLES[0];
}

function getReelVibe(id) {
  return REEL_VIBES.find((v) => v.id === id) || REEL_VIBES[0];
}

function getZone(id, villageState) {
  const zones = getAllZonesForVillage(villageState);
  return zones.find((z) => z.id === id) || zones[0];
}

function pickPositionInZone(zoneId, villageState, existingChars = []) {
  const zone = getZone(zoneId, villageState);
  let best = { x: (zone.xMin + zone.xMax) / 2, y: (zone.yMin + zone.yMax) / 2 };
  let bestDist = -1;

  for (let i = 0; i < 20; i++) {
    const x = +(zone.xMin + Math.random() * (zone.xMax - zone.xMin)).toFixed(2);
    const y = +(zone.yMin + Math.random() * (zone.yMax - zone.yMin)).toFixed(2);
    let minD = 999;
    for (const c of existingChars) {
      const dx = (c.x - x) * 1.3;
      const dy = (c.y - y) * 1.8;
      const d = Math.hypot(dx, dy);
      if (d < minD) minD = d;
    }
    if (minD > bestDist) {
      bestDist = minD;
      best = { x, y };
    }
  }
  return { ...best, districtId: zone.districtId, districtIndex: zone.districtIndex };
}

module.exports = {
  OUTFITS,
  PET_OUTFITS,
  PROPS,
  PET_PROPS,
  STYLES,
  REEL_VIBES,
  BUILTIN_DISTRICTS,
  QUICK_PHRASES,
  PET_PHRASES,
  VOICE_PROMPTS,
  getDistrictsForVillage,
  buildDefaultZonesForDistrict,
  getAllZonesForVillage,
  getOutfit,
  getProp,
  getStyle,
  getReelVibe,
  getZone,
  pickPositionInZone,
};
