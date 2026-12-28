'use strict';

/**
 * Original MIT-Licensed Demo Artwork & Studio Preview Generator ($0.00)
 *
 * Generates 100% original fictional holiday miniatures, pose sprites,
 * Character Studio visual preview cards, and bundled sample Picture Book
 * keepsakes using layered storybook SVG rendered via sharp.
 *
 * Zero real-person likenesses, zero private photos, zero external API calls,
 * and zero embedded EXIF/XMP metadata.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const DEMO_CAST_DIR = path.join(ROOT, 'public', 'assets', 'demo', 'cast');
const DEMO_KEEPSAKES_DIR = path.join(ROOT, 'public', 'assets', 'demo', 'keepsakes');
const STUDIO_PREVIEWS_DIR = path.join(ROOT, 'public', 'assets', 'studio-previews');
const SCENES_DIR = path.join(ROOT, 'public', 'assets', 'scenes');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

const DEMO_HUMANS = [
  {
    id: 'barnaby',
    name: 'Barnaby',
    role: 'Gingerbread Baker',
    skin: '#f6c8a8',
    skinShade: '#df9e78',
    hair: '#6b3e26',
    beard: '#6b3e26',
    coat: '#b9242d',
    coatAccent: '#f8efe0',
    pants: '#3a4a63',
    boots: '#4a2b18',
    hatType: 'chef',
    prop: 'cookie',
    scarf: '#216b43',
  },
  {
    id: 'clara',
    name: 'Clara',
    role: 'Holiday Caroler',
    skin: '#f7cfb5',
    skinShade: '#dfb090',
    hair: '#4a291a',
    beard: null,
    coat: '#1c6b47',
    coatAccent: '#fff6e8',
    pants: '#28364a',
    boots: '#5c2d1c',
    hatType: 'beret',
    prop: 'lantern',
    scarf: '#c82834',
    dress: true,
    longHair: true,
  },
  {
    id: 'pip',
    name: 'Pip',
    role: 'Toymaker Elf',
    skin: '#f9d5bc',
    skinShade: '#e3b292',
    hair: '#c9782b',
    beard: null,
    coat: '#1f7a44',
    coatAccent: '#e6b84c',
    pants: '#c82834',
    boots: '#195432',
    hatType: 'elf',
    prop: 'gift',
    scarf: '#e6b84c',
    stripedLegs: true,
    freckles: true,
  },
  {
    id: 'mabel',
    name: 'Mabel',
    role: 'Cocoa Keeper',
    skin: '#d9986d',
    skinShade: '#b8764c',
    hair: '#2b1b15',
    beard: null,
    coat: '#1e6e82',
    coatAccent: '#f7ead6',
    pants: '#402925',
    boots: '#593320',
    hatType: 'beanie',
    prop: 'cocoa',
    scarf: '#d9483b',
    longHair: true,
  },
  {
    id: 'finn',
    name: 'Finn',
    role: 'Pond Skater',
    skin: '#f3c3a1',
    skinShade: '#d89f78',
    hair: '#d9a441',
    beard: null,
    coat: '#26497a',
    coatAccent: '#f4e8d2',
    pants: '#293241',
    boots: '#382519',
    hatType: 'earmuffs',
    prop: 'mitten',
    scarf: '#e3a72f',
  },
  {
    id: 'wally',
    name: 'Wally',
    role: 'Express Conductor',
    skin: '#eec09f',
    skinShade: '#d29a76',
    hair: '#cfd6df',
    mustache: '#e3e8ef',
    coat: '#1f3354',
    coatAccent: '#e8bd55',
    pants: '#1a263b',
    boots: '#241b16',
    hatType: 'conductor',
    prop: 'lantern',
    scarf: '#b8252f',
  },
];

const DEMO_PETS = [
  {
    id: 'biscuit',
    name: 'Biscuit',
    role: 'Gingerbread Pup',
    fur: '#b86c3b',
    furLight: '#d9915d',
    furDark: '#874923',
    ear: '#783c1b',
    sweater: '#9e5628',
    sweaterTrim: '#fff5e4',
    scarf: '#c82834',
    hat: 'elf',
    kind: 'terrier',
  },
  {
    id: 'mochi',
    name: 'Mochi',
    role: 'Snowball Pup',
    fur: '#f6f2eb',
    furLight: '#ffffff',
    furDark: '#d8d2c7',
    ear: '#e5ddd0',
    sweater: '#1d6b47',
    sweaterTrim: '#f2c96b',
    scarf: '#c92a35',
    hat: 'santa',
    kind: 'fluffy',
  },
];

function renderHumanSvg(c, pose = 'idle', style = 'storybook') {
  const isDance = pose === 'dance';
  const isWave = pose === 'wave';
  const isSnow = pose === 'snowball';
  const bodyRot = isDance ? -6 : isSnow ? 5 : 0;
  const headRot = isDance ? 7 : isWave ? -5 : isSnow ? -4 : 0;
  const bounceY = isDance ? -14 : 0;

  const isPlush = style === 'plush-toy';
  const isCartoon = style === 'frosty';
  const strokeCol = isCartoon ? '#231815' : '#3a2216';
  const strokeW = isCartoon ? 5 : 3;

  const hatSvg = (() => {
    if (c.hatType === 'chef') {
      return `
        <path d="M185,135 C170,95 205,72 232,85 C248,60 282,60 296,85 C325,72 356,98 340,135 Z" fill="#fffaf0" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <rect x="190" y="130" width="145" height="30" rx="8" fill="#f3e9d6" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <circle cx="322" cy="144" r="7" fill="#c82834"/>
        <ellipse cx="310" cy="142" rx="11" ry="5" transform="rotate(-20 310 142)" fill="#227a44"/>
        <ellipse cx="332" cy="149" rx="10" ry="5" transform="rotate(20 332 149)" fill="#227a44"/>`;
    }
    if (c.hatType === 'beret') {
      return `
        <path d="M174,155 C175,105 225,84 265,88 C312,92 346,118 342,155 Z" fill="#b8242e" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <rect x="180" y="148" width="162" height="18" rx="9" fill="#fff6e8" stroke="${strokeCol}" stroke-width="2.5"/>
        <circle cx="262" cy="84" r="12" fill="#fff6e8" stroke="${strokeCol}" stroke-width="2.5"/>`;
    }
    if (c.hatType === 'elf') {
      return `
        <path d="M186,158 C196,100 245,58 326,46 C296,95 316,125 335,158 Z" fill="#1e7b44" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <path d="M180,152 L205,172 L230,152 L258,172 L286,152 L314,172 L340,152 L340,142 L180,142 Z" fill="#c82834" stroke="${strokeCol}" stroke-width="2.5"/>
        <circle cx="332" cy="52" r="13" fill="#f2c44e" stroke="${strokeCol}" stroke-width="2.5"/>`;
    }
    if (c.hatType === 'beanie') {
      return `
        <path d="M182,155 C186,95 220,76 262,76 C304,76 338,95 342,155 Z" fill="#f3e6cf" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <path d="M192,126 L332,126" stroke="#c82834" stroke-width="10" stroke-dasharray="14 10"/>
        <rect x="176" y="142" width="172" height="26" rx="12" fill="#e6d3b3" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <circle cx="262" cy="64" r="20" fill="#fffaf0" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;
    }
    if (c.hatType === 'earmuffs') {
      return `
        <path d="M174,210 C174,108 350,108 350,210" fill="none" stroke="#c82834" stroke-width="16" stroke-linecap="round"/>
        <ellipse cx="172" cy="216" rx="22" ry="30" fill="#d9323e" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <ellipse cx="352" cy="216" rx="22" ry="30" fill="#d9323e" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;
    }
    // conductor
    return `
      <path d="M180,148 L194,100 L330,100 L344,148 Z" fill="#1d2f4f" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      <ellipse cx="262" cy="148" rx="92" ry="14" fill="#111b2e" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      <rect x="236" y="114" width="52" height="18" rx="6" fill="#f0c351" stroke="${strokeCol}" stroke-width="2"/>`;
  })();

  const leftArmSvg = isDance
    ? `<path d="M196,320 C145,295 112,250 102,202" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
       <circle cx="98" cy="196" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>`
    : `<path d="M196,328 C154,360 138,402 142,438" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
       <circle cx="144" cy="444" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;

  const rightArmSvg = isWave
    ? `<path d="M328,324 C378,290 412,235 424,175" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
       <circle cx="428" cy="166" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <path d="M452,132 Q466,148 456,170" fill="none" stroke="#ffd970" stroke-width="6" stroke-linecap="round"/>
       <path d="M468,122 Q486,146 472,178" fill="none" stroke="#ffd970" stroke-width="5" stroke-linecap="round" opacity="0.8"/>`
    : isDance
      ? `<path d="M328,320 C376,295 408,248 420,198" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
         <circle cx="424" cy="192" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
         <text x="435" y="138" font-size="38" fill="#ffd970" font-family="serif">♪</text>
         <text x="68" y="142" font-size="34" fill="#ffd970" font-family="serif">♫</text>`
      : isSnow
        ? `<path d="M328,324 C374,306 410,270 426,226" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
           <circle cx="428" cy="222" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
           <circle cx="442" cy="194" r="30" fill="url(#snowGrad)" stroke="#8cb6db" stroke-width="3"/>
           <path d="M372,175 Q410,152 448,158" fill="none" stroke="#ffffff" stroke-width="5" stroke-dasharray="10 8" stroke-linecap="round" opacity="0.85"/>`
        : `<path d="M328,328 C370,360 384,402 380,438" fill="none" stroke="${c.coat}" stroke-width="44" stroke-linecap="round"/>
           <circle cx="378" cy="444" r="24" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;

  const propSvg = (() => {
    if (isSnow || isWave || isDance) return '';
    if (c.prop === 'lantern') {
      return `
        <rect x="364" y="456" width="32" height="44" rx="8" fill="#ffe28a" stroke="#6b4b1e" stroke-width="4"/>
        <circle cx="380" cy="478" r="10" fill="#fff9d6"/>`;
    }
    if (c.prop === 'cocoa') {
      return `
        <rect x="358" y="422" width="38" height="36" rx="8" fill="#c82834" stroke="${strokeCol}" stroke-width="3"/>
        <ellipse cx="377" cy="422" rx="18" ry="6" fill="#5e3018"/>
        <circle cx="372" cy="421" r="5" fill="#fffaf0"/><circle cx="383" cy="422" r="5" fill="#fffaf0"/>`;
    }
    if (c.prop === 'cookie') {
      return `<circle cx="378" cy="442" r="22" fill="#a8632d" stroke="${strokeCol}" stroke-width="3"/>
              <circle cx="372" cy="436" r="3" fill="#fff"/><circle cx="384" cy="436" r="3" fill="#fff"/>
              <path d="M370,448 Q378,455 386,448" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
    }
    if (c.prop === 'gift') {
      return `<rect x="356" y="424" width="44" height="40" rx="6" fill="#d9323e" stroke="${strokeCol}" stroke-width="3"/>
              <rect x="374" y="424" width="8" height="40" fill="#f3c64f"/>
              <rect x="356" y="440" width="44" height="8" fill="#f3c64f"/>`;
    }
    return '';
  })();

  const legsSvg = c.stripedLegs
    ? `<rect x="214" y="470" width="38" height="118" rx="16" fill="#fff6e8" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <rect x="214" y="490" width="38" height="16" fill="#c82834"/><rect x="214" y="524" width="38" height="16" fill="#c82834"/><rect x="214" y="556" width="38" height="16" fill="#c82834"/>
       <rect x="272" y="470" width="38" height="118" rx="16" fill="#fff6e8" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <rect x="272" y="490" width="38" height="16" fill="#c82834"/><rect x="272" y="524" width="38" height="16" fill="#c82834"/><rect x="272" y="556" width="38" height="16" fill="#c82834"/>`
    : `<rect x="214" y="470" width="40" height="118" rx="18" fill="${c.pants}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <rect x="270" y="470" width="40" height="118" rx="18" fill="${c.pants}" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;

  const torsoSvg = c.dress
    ? `<path d="M196,306 L328,306 L356,496 C312,516 212,516 168,496 Z" fill="url(#coatGrad)" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <path d="M170,486 C214,504 310,504 354,486 L356,502 C312,520 212,520 168,502 Z" fill="${c.coatAccent}"/>`
    : `<rect x="186" y="302" width="152" height="186" rx="44" fill="url(#coatGrad)" stroke="${strokeCol}" stroke-width="${strokeW}"/>
       <rect x="188" y="454" width="148" height="24" rx="10" fill="${c.coatAccent}" opacity="0.92"/>
       <circle cx="262" cy="364" r="9" fill="${c.coatAccent}"/><circle cx="262" cy="402" r="9" fill="${c.coatAccent}"/><circle cx="262" cy="438" r="9" fill="${c.coatAccent}"/>`;

  const smilePath = isWave || isDance
    ? `<path d="M238,248 Q262,276 286,248 Z" fill="#8f2930" stroke="${strokeCol}" stroke-width="2.5"/>`
    : `<path d="M238,250 Q262,270 286,250" fill="none" stroke="${strokeCol}" stroke-width="5" stroke-linecap="round"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="660" viewBox="0 0 520 660">
    <defs>
      <radialGradient id="skinGrad" cx="42%" cy="35%" r="65%">
        <stop offset="0%" stop-color="${c.skin}"/>
        <stop offset="100%" stop-color="${c.skinShade}"/>
      </radialGradient>
      <linearGradient id="coatGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c.coat}"/>
        <stop offset="100%" stop-color="#1b1414" stop-opacity="0.35"/>
      </linearGradient>
      <radialGradient id="snowGrad" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="#cde2f5"/>
      </radialGradient>
    </defs>
    <g transform="translate(0, ${bounceY}) rotate(${bodyRot} 260 440)">
      <!-- Ground contact shadow -->
      <ellipse cx="262" cy="616" rx="92" ry="18" fill="#000000" opacity="0.22"/>
      <!-- Legs & Boots -->
      ${legsSvg}
      <ellipse cx="226" cy="596" rx="34" ry="20" fill="${c.boots}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      <ellipse cx="298" cy="596" rx="34" ry="20" fill="${c.boots}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      <!-- Back Hair -->
      ${c.longHair ? `<path d="M174,180 C158,242 162,316 188,334 L336,334 C362,316 366,242 350,180 Z" fill="${c.hair}" stroke="${strokeCol}" stroke-width="${strokeW}"/>` : ''}
      <!-- Arms -->
      ${leftArmSvg}
      ${rightArmSvg}
      <!-- Torso -->
      ${torsoSvg}
      ${isPlush ? `<rect x="200" y="320" width="124" height="148" rx="32" fill="none" stroke="#ffffff" stroke-width="3" stroke-dasharray="8 8" opacity="0.45"/>` : ''}
      <!-- Scarf -->
      <rect x="202" y="286" width="120" height="36" rx="16" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      <path d="M276,310 L306,310 L314,386 L282,380 Z" fill="${c.scarf}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
      ${propSvg}
      <!-- Head -->
      <g transform="rotate(${headRot} 262 215)">
        <circle cx="182" cy="218" r="18" fill="${c.skinShade}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <circle cx="342" cy="218" r="18" fill="${c.skinShade}" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <ellipse cx="262" cy="214" rx="82" ry="86" fill="url(#skinGrad)" stroke="${strokeCol}" stroke-width="${strokeW}"/>
        <!-- Hair bangs -->
        <path d="M182,190 C190,136 334,136 342,190 C316,162 288,166 262,162 C232,166 206,164 182,190 Z" fill="${c.hair}"/>
        <!-- Beard / Mustache -->
        ${c.beard ? `<path d="M192,232 C196,294 234,308 262,308 C290,308 328,294 332,232 C308,256 286,262 262,262 C238,262 216,256 192,232 Z" fill="${c.beard}" opacity="0.92"/>` : ''}
        ${c.mustache ? `<path d="M222,248 C236,232 252,236 262,246 C272,236 288,232 302,248 C286,258 272,254 262,248 C252,254 238,258 222,248 Z" fill="${c.mustache}" stroke="${strokeCol}" stroke-width="2"/>` : ''}
        <!-- Rosy cheeks -->
        <ellipse cx="216" cy="236" rx="16" ry="10" fill="#e86f78" opacity="0.52"/>
        <ellipse cx="308" cy="236" rx="16" ry="10" fill="#e86f78" opacity="0.52"/>
        ${c.freckles ? `<circle cx="212" cy="232" r="2.2" fill="#9c5634"/><circle cx="222" cy="238" r="2.2" fill="#9c5634"/><circle cx="302" cy="238" r="2.2" fill="#9c5634"/><circle cx="312" cy="232" r="2.2" fill="#9c5634"/>` : ''}
        <!-- Eyes -->
        <circle cx="230" cy="208" r="12" fill="#1e1816"/>
        <circle cx="294" cy="208" r="12" fill="#1e1816"/>
        <circle cx="234" cy="204" r="4.5" fill="#ffffff"/>
        <circle cx="298" cy="204" r="4.5" fill="#ffffff"/>
        <path d="M214,190 Q230,182 246,190" fill="none" stroke="${c.hair}" stroke-width="5" stroke-linecap="round"/>
        <path d="M278,190 Q294,182 310,190" fill="none" stroke="${c.hair}" stroke-width="5" stroke-linecap="round"/>
        <!-- Nose & Smile -->
        <ellipse cx="262" cy="226" rx="10" ry="8" fill="#df8972"/>
        ${smilePath}
        <!-- Hat -->
        ${hatSvg}
      </g>
    </g>
  </svg>`;
}

function renderPetSvg(p, pose = 'idle', style = 'storybook', outfitOverride = null) {
  const isDance = pose === 'dance';
  const isWave = pose === 'wave';
  const isSnow = pose === 'snowball';
  const strokeCol = style === 'frosty' ? '#231815' : '#3d2416';
  const sw = style === 'frosty' ? 5 : 3;
  const bounceY = isDance ? -18 : 0;
  const tilt = isDance ? 7 : isWave ? -4 : 0;
  const sweaterColor = outfitOverride?.sweater ?? p.sweater;
  const trimColor = outfitOverride?.trim ?? p.sweaterTrim;
  const hatKind = outfitOverride?.hat ?? p.hat;
  const noOutfit = outfitOverride?.natural === true;

  const hatSvg = (() => {
    if (noOutfit || hatKind === 'none') return '';
    if (hatKind === 'santa') {
      return `<path d="M206,190 C216,136 276,120 318,154 L298,194 Z" fill="#c82834" stroke="${strokeCol}" stroke-width="${sw}"/>
              <rect x="200" y="182" width="110" height="20" rx="10" fill="#fffaf0" stroke="${strokeCol}" stroke-width="2.5"/>
              <circle cx="322" cy="158" r="14" fill="#fffaf0" stroke="${strokeCol}" stroke-width="2.5"/>`;
    }
    if (hatKind === 'rudolph') {
      return `<path d="M224,188 L206,130 M214,154 L192,146 M216,142 L232,130" stroke="#6e4223" stroke-width="10" stroke-linecap="round"/>
              <path d="M296,188 L314,130 M306,154 L328,146 M304,142 L288,130" stroke="#6e4223" stroke-width="10" stroke-linecap="round"/>`;
    }
    if (hatKind === 'cowboy') {
      return `<path d="M210,184 L228,144 L292,144 L310,184 Z" fill="#8f4b23" stroke="${strokeCol}" stroke-width="${sw}"/>
              <ellipse cx="260" cy="186" rx="76" ry="14" fill="#733918" stroke="${strokeCol}" stroke-width="${sw}"/>`;
    }
    // elf
    return `<path d="M212,190 C222,140 264,122 316,138 L302,192 Z" fill="#1e7b44" stroke="${strokeCol}" stroke-width="${sw}"/>
            <circle cx="320" cy="142" r="12" fill="#f2c44e" stroke="${strokeCol}" stroke-width="2.5"/>`;
  })();

  const pawSvg = isWave
    ? `<ellipse cx="348" cy="368" rx="22" ry="30" transform="rotate(-35 348 368)" fill="${p.furLight}" stroke="${strokeCol}" stroke-width="${sw}"/>
       <path d="M376,330 Q392,346 382,366" fill="none" stroke="#ffd970" stroke-width="6" stroke-linecap="round"/>`
    : isSnow
      ? `<ellipse cx="346" cy="378" rx="22" ry="28" transform="rotate(-24 346 378)" fill="${p.furLight}" stroke="${strokeCol}" stroke-width="${sw}"/>
         <circle cx="372" cy="350" r="28" fill="#ffffff" stroke="#8cb6db" stroke-width="3"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="600" viewBox="0 0 520 600">
    <g transform="translate(0, ${bounceY}) rotate(${tilt} 260 400)">
      <ellipse cx="260" cy="544" rx="108" ry="18" fill="#000000" opacity="0.22"/>
      <!-- Wagging tail -->
      <path d="M158,420 C112,390 104,344 134,328" fill="none" stroke="${p.fur}" stroke-width="28" stroke-linecap="round"/>
      <!-- Back Legs -->
      <ellipse cx="192" cy="516" rx="34" ry="26" fill="${p.furDark}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <ellipse cx="328" cy="516" rx="34" ry="26" fill="${p.furDark}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <!-- Body -->
      <ellipse cx="260" cy="436" rx="104" ry="92" fill="${p.fur}" stroke="${strokeCol}" stroke-width="${sw}"/>
      ${!noOutfit ? `
        <path d="M168,402 C180,362 340,362 352,402 L348,478 C306,496 214,496 172,478 Z" fill="${sweaterColor}" stroke="${strokeCol}" stroke-width="${sw}"/>
        <path d="M174,430 L198,414 L222,430 L246,414 L270,430 L294,414 L318,430 L344,414" fill="none" stroke="${trimColor}" stroke-width="7" stroke-linecap="round"/>
      ` : ''}
      <!-- Front Paws -->
      <rect x="206" y="454" width="38" height="82" rx="18" fill="${p.furLight}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <rect x="276" y="454" width="38" height="82" rx="18" fill="${p.furLight}" stroke="${strokeCol}" stroke-width="${sw}"/>
      ${pawSvg}
      <!-- Festive Collar / Bowtie -->
      ${!noOutfit ? `
        <rect x="196" y="346" width="128" height="26" rx="13" fill="${p.scarf}" stroke="${strokeCol}" stroke-width="${sw}"/>
        <circle cx="260" cy="364" r="14" fill="#f3c64f" stroke="${strokeCol}" stroke-width="2.5"/>
      ` : `<rect x="200" y="348" width="120" height="20" rx="10" fill="#c82834" stroke="${strokeCol}" stroke-width="2.5"/>`}
      <!-- Ears -->
      <ellipse cx="164" cy="252" rx="30" ry="58" transform="rotate(18 164 252)" fill="${p.ear}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <ellipse cx="356" cy="252" rx="30" ry="58" transform="rotate(-18 356 252)" fill="${p.ear}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <!-- Head -->
      <ellipse cx="260" cy="264" rx="92" ry="82" fill="${p.fur}" stroke="${strokeCol}" stroke-width="${sw}"/>
      <ellipse cx="260" cy="292" rx="48" ry="34" fill="${p.furLight}"/>
      <!-- Eyes -->
      <circle cx="222" cy="252" r="14" fill="#1e1816"/><circle cx="227" cy="247" r="5" fill="#ffffff"/>
      <circle cx="298" cy="252" r="14" fill="#1e1816"/><circle cx="303" cy="247" r="5" fill="#ffffff"/>
      <!-- Nose & Happy Tongue -->
      <ellipse cx="260" cy="278" rx="18" ry="13" fill="${hatKind === 'rudolph' ? '#d92632' : '#261a16'}"/>
      <path d="M240,296 Q260,312 280,296" fill="none" stroke="${strokeCol}" stroke-width="4" stroke-linecap="round"/>
      <path d="M250,302 C250,322 270,322 270,302 Z" fill="#e86f7c"/>
      ${hatSvg}
      ${isDance ? `<text x="366" y="218" font-size="38" fill="#ffd970" font-family="serif">♪</text>` : ''}
    </g>
  </svg>`;
}

function escXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderStudioPreviewCardSvg({ title, subtitle, bg1, bg2, badge, innerSvg }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="620" viewBox="0 0 520 620">
    <defs>
      <linearGradient id="cardBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="520" height="620" rx="28" fill="url(#cardBg)"/>
    <!-- Soft snowfall -->
    <circle cx="64" cy="72" r="5" fill="#fff" opacity="0.45"/>
    <circle cx="442" cy="96" r="6" fill="#fff" opacity="0.4"/>
    <circle cx="110" cy="180" r="4" fill="#fff" opacity="0.35"/>
    <circle cx="410" cy="220" r="4" fill="#fff" opacity="0.35"/>
    <circle cx="80" cy="360" r="5" fill="#fff" opacity="0.3"/>
    <circle cx="458" cy="380" r="5" fill="#fff" opacity="0.3"/>
    <!-- Inner fictional miniature -->
    <g transform="translate(52, 22) scale(0.80)">
      ${innerSvg}
    </g>
    <!-- Label ribbon -->
    <rect x="24" y="514" width="472" height="84" rx="18" fill="#17121b" fill-opacity="0.78"/>
    <text x="260" y="550" text-anchor="middle" fill="#fff5df" font-family="Georgia, serif" font-weight="bold" font-size="26">${escXml(title)}</text>
    <text x="260" y="579" text-anchor="middle" fill="#e8c87d" font-family="sans-serif" font-size="16">${escXml(subtitle)}</text>
    <rect x="24" y="20" width="166" height="32" rx="16" fill="#17121b" fill-opacity="0.65"/>
    <text x="107" y="41" text-anchor="middle" fill="#f5d98a" font-family="sans-serif" font-weight="bold" font-size="14">${escXml(badge)}</text>
  </svg>`;
}

async function renderSvgToPng(svg, outPath, width, height) {
  await sharp(Buffer.from(svg))
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function renderSvgToJpg(svg, outPath, width, height) {
  await sharp(Buffer.from(svg))
    .resize(width, height, { fit: 'cover' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(outPath);
}

async function buildSampleKeepsake({ sceneFile, castEntries, headline, subline, outFile }) {
  const scenePath = path.join(SCENES_DIR, sceneFile);
  const base = sharp(scenePath).resize(1280, 720, { fit: 'cover' });
  const composites = [];

  for (const item of castEntries) {
    const spriteBuf = await sharp(item.spritePath)
      .resize({ height: item.h, fit: 'inside' })
      .png()
      .toBuffer();
    const meta = await sharp(spriteBuf).metadata();
    composites.push({
      input: spriteBuf,
      left: Math.round(item.x - (meta.width || 160) / 2),
      top: Math.round(item.y - (meta.height || item.h)),
    });
  }

  const overlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <rect x="14" y="14" width="1252" height="692" rx="18" fill="none" stroke="#f7e7c4" stroke-width="10" opacity="0.92"/>
    <rect x="28" y="28" width="1224" height="664" rx="12" fill="none" stroke="#c89e47" stroke-width="2" opacity="0.75"/>
    <rect x="44" y="42" width="460" height="82" rx="16" fill="#1b141a" fill-opacity="0.76"/>
    <text x="66" y="79" fill="#fff5df" font-family="Georgia, serif" font-weight="bold" font-size="27">${escXml(headline)}</text>
    <text x="66" y="107" fill="#f0cb73" font-family="sans-serif" font-size="16">${escXml(subline)}</text>
    <rect x="1032" y="46" width="204" height="36" rx="18" fill="#1e6b47" fill-opacity="0.9"/>
    <text x="1134" y="69" text-anchor="middle" fill="#fffaf0" font-family="sans-serif" font-weight="bold" font-size="14">SAMPLE KEEPSAKE</text>
  </svg>`;

  composites.push({ input: Buffer.from(overlaySvg), left: 0, top: 0 });

  await base.composite(composites).jpeg({ quality: 88, mozjpeg: true }).toFile(outFile);
}

async function main() {
  ensureDir(DEMO_CAST_DIR);
  ensureDir(DEMO_KEEPSAKES_DIR);
  ensureDir(STUDIO_PREVIEWS_DIR);

  const poses = ['idle', 'wave', 'dance', 'snowball'];

  // 1. Fictional Human Cast (6 x 4 = 24 PNG sprites)
  for (const h of DEMO_HUMANS) {
    const dir = path.join(DEMO_CAST_DIR, h.id);
    ensureDir(dir);
    for (const pose of poses) {
      const svg = renderHumanSvg(h, pose, 'storybook');
      await renderSvgToPng(svg, path.join(dir, `${pose}.png`), 440, 560);
    }
  }

  // 2. Fictional Pet Cast (2 x 4 = 8 PNG sprites)
  for (const p of DEMO_PETS) {
    const dir = path.join(DEMO_CAST_DIR, p.id);
    ensureDir(dir);
    for (const pose of poses) {
      const svg = renderPetSvg(p, pose, 'storybook');
      await renderSvgToPng(svg, path.join(dir, `${pose}.png`), 420, 480);
    }
  }

  // 3. Original Studio Style Previews (6 open-source styles x person + pet = 12)
  const styleCards = [
    { id: 'mix', title: 'Rudolph × Frosty', subtitle: 'Stop-motion felt & storybook charm', bg1: '#233b5d', bg2: '#5c2630', badge: 'STYLE PREVIEW' },
    { id: 'pixar-3d', title: '3D Animated Star', subtitle: 'Glossy cinema lighting & expressive charm', bg1: '#1d4d6b', bg2: '#352254', badge: 'STYLE PREVIEW' },
    { id: 'plush-toy', title: 'Handmade Cozy Plushie', subtitle: 'Soft stitched felt & yarn embroidery', bg1: '#593326', bg2: '#29483b', badge: 'STYLE PREVIEW' },
    { id: 'ghibli-storybook', title: 'Storybook Gouache', subtitle: 'Warm hand-painted winter illustration', bg1: '#2d524a', bg2: '#6b4728', badge: 'STYLE PREVIEW' },
    { id: 'rudolph', title: '1964 Stop-Motion Clay', subtitle: 'Vintage handcrafted tabletop miniature', bg1: '#4d2b24', bg2: '#1f364d', badge: 'STYLE PREVIEW' },
    { id: 'frosty', title: '1969 Classic Cartoon', subtitle: 'Ink-and-paint holiday special cel art', bg1: '#1d4469', bg2: '#3c6e8c', badge: 'STYLE PREVIEW' },
  ];
  const samplePerson = DEMO_HUMANS[0];
  const samplePet = DEMO_PETS[0];

  for (const s of styleCards) {
    const personInner = renderHumanSvg(samplePerson, 'wave', s.id).replace(/<\/?svg[^>]*>/g, '');
    const petInner = renderPetSvg(samplePet, 'wave', s.id).replace(/<\/?svg[^>]*>/g, '');
    await renderSvgToJpg(
      renderStudioPreviewCardSvg({ ...s, innerSvg: personInner }),
      path.join(STUDIO_PREVIEWS_DIR, `style-${s.id}-person.jpg`),
      420,
      500
    );
    await renderSvgToJpg(
      renderStudioPreviewCardSvg({ ...s, innerSvg: petInner }),
      path.join(STUDIO_PREVIEWS_DIR, `style-${s.id}-pet.jpg`),
      420,
      500
    );
  }

  // 4. Original Pet Outfit Previews (8 fictional pup previews)
  const petOutfits = [
    { id: 'pet-ugly-sweater', title: 'Holiday Ugly Sweater', subtitle: 'Festive patterned knit pet sweater', sweater: '#b9242d', trim: '#f4e6c8', hat: 'none' },
    { id: 'pet-nashville', title: 'Country Cowboy Pup', subtitle: 'Felt cowboy hat & holiday bandana', sweater: '#7a4421', trim: '#e8bd55', hat: 'cowboy' },
    { id: 'pet-rudolph', title: 'Reindeer Antlers Pup', subtitle: 'Cozy scarf & glowing reindeer nose', sweater: '#216b43', trim: '#c82834', hat: 'rudolph' },
    { id: 'pet-santa', title: "Santa's Little Pup", subtitle: 'Velvet Santa coat & fluffy pom hat', sweater: '#c82834', trim: '#ffffff', hat: 'santa' },
    { id: 'pet-fancy', title: 'Holiday Gala Bowtie', subtitle: 'Emerald velvet vest & golden bow', sweater: '#18543a', trim: '#f2c44e', hat: 'none' },
    { id: 'pet-elf', title: 'Workshop Elf Pup', subtitle: 'North Pole elf tunic & jingle cap', sweater: '#1f7a44', trim: '#f2c44e', hat: 'elf' },
    { id: 'pet-gingerbread', title: 'Gingerbread Pup', subtitle: 'Icing-piped cinnamon sweater', sweater: '#9e5628', trim: '#fff6e8', hat: 'none' },
    { id: 'pet-natural', title: 'Natural Coat', subtitle: 'Festive collar only — au naturel!', natural: true },
  ];
  for (const po of petOutfits) {
    const inner = renderPetSvg(DEMO_PETS[1], 'idle', 'storybook', po).replace(/<\/?svg[^>]*>/g, '');
    await renderSvgToJpg(
      renderStudioPreviewCardSvg({
        title: po.title,
        subtitle: po.subtitle,
        bg1: '#253952',
        bg2: '#4f2730',
        badge: 'PET OUTFIT',
        innerSvg: inner,
      }),
      path.join(STUDIO_PREVIEWS_DIR, `pet-outfit-${po.id}.jpg`),
      420,
      500
    );
  }

  // 5. Keep-Original Human Outfit preview
  const keepInner = renderHumanSvg(DEMO_HUMANS[3], 'idle', 'storybook').replace(/<\/?svg[^>]*>/g, '');
  await renderSvgToJpg(
    renderStudioPreviewCardSvg({
      title: 'Keep My Photo Outfit',
      subtitle: 'Matches the clothes in your photo',
      bg1: '#234052',
      bg2: '#3f2e4a',
      badge: 'OUTFIT OPTION',
      innerSvg: keepInner,
    }),
    path.join(STUDIO_PREVIEWS_DIR, 'outfit-keep-original.jpg'),
    420,
    500
  );

  // 6. Three Bundled Sample Picture Book Keepsake Cards (fictional cast on cleared generic scenes)
  await buildSampleKeepsake({
    sceneFile: 'village.jpg',
    headline: 'Greetings from Gingerbread Lane',
    subline: 'Barnaby, Clara, Pip, Biscuit & Mochi • Sample Village',
    outFile: path.join(DEMO_KEEPSAKES_DIR, 'sample-card-gingerbread-lane.jpg'),
    castEntries: [
      { spritePath: path.join(DEMO_CAST_DIR, 'barnaby', 'wave.png'), x: 430, y: 660, h: 280 },
      { spritePath: path.join(DEMO_CAST_DIR, 'clara', 'idle.png'), x: 610, y: 665, h: 268 },
      { spritePath: path.join(DEMO_CAST_DIR, 'pip', 'dance.png'), x: 780, y: 662, h: 215 },
      { spritePath: path.join(DEMO_CAST_DIR, 'biscuit', 'wave.png'), x: 310, y: 675, h: 145 },
      { spritePath: path.join(DEMO_CAST_DIR, 'mochi', 'idle.png'), x: 910, y: 675, h: 165 },
    ],
  });

  await buildSampleKeepsake({
    sceneFile: 'chalet.jpg',
    headline: 'Fireside Cocoa at Alpine Chalet',
    subline: 'Mabel, Wally, Clara & Mochi • Sample Village',
    outFile: path.join(DEMO_KEEPSAKES_DIR, 'sample-card-alpine-chalet.jpg'),
    castEntries: [
      { spritePath: path.join(DEMO_CAST_DIR, 'mabel', 'idle.png'), x: 470, y: 665, h: 270 },
      { spritePath: path.join(DEMO_CAST_DIR, 'wally', 'wave.png'), x: 660, y: 665, h: 286 },
      { spritePath: path.join(DEMO_CAST_DIR, 'clara', 'dance.png'), x: 850, y: 665, h: 266 },
      { spritePath: path.join(DEMO_CAST_DIR, 'mochi', 'wave.png'), x: 340, y: 675, h: 162 },
    ],
  });

  await buildSampleKeepsake({
    sceneFile: 'rink.jpg',
    headline: 'Winter Night on Starlight Pond',
    subline: 'Finn, Pip, Barnaby & Biscuit • Sample Village',
    outFile: path.join(DEMO_KEEPSAKES_DIR, 'sample-card-starlight-rink.jpg'),
    castEntries: [
      { spritePath: path.join(DEMO_CAST_DIR, 'finn', 'dance.png'), x: 460, y: 650, h: 272 },
      { spritePath: path.join(DEMO_CAST_DIR, 'pip', 'snowball.png'), x: 645, y: 654, h: 215 },
      { spritePath: path.join(DEMO_CAST_DIR, 'barnaby', 'snowball.png'), x: 840, y: 654, h: 280 },
      { spritePath: path.join(DEMO_CAST_DIR, 'biscuit', 'dance.png'), x: 345, y: 666, h: 145 },
    ],
  });

  console.log('✅ Generated 32 fictional cast pose sprites, 21 Studio preview cards, and 3 sample Picture Book keepsakes ($0.00).');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
