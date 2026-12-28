'use strict';

/**
 * Holiday World Games Room — Server-Authoritative Live Catalog & Capability Registry
 *
 * Integration Lead Guarantees:
 * - Shows ONLY genuinely working, live games to family visitors (unfinished / unmerged
 *   integrations stay HIDDEN — zero dead buttons, zero misleading availability!).
 * - Auto-activates Santa's Sketch & Guess once `lib/sketch-engine.js` is merged cleanly.
 * - Activates Magical Toy Garage (Toybox Stunt & Trap Lab) ONLY when explicitly configured via
 *   `TOYBOX_LAUNCH_ENABLED=true`, `TOYBOX_APP_URL`, and `TOYBOX_INTEGRATION_SECRET`, and displays
 *   ONLY family-scoped Toybox rooms belonging to this village.
 * - Warm, handcrafted family-facing copy — ZERO visible prices, `$0.00` messages, or technical AI jargon!
 */

const fs = require('fs');
const path = require('path');
const sketchBridge = require('./sketch-bridge');
const toyboxLaunch = require('./toybox-launch');

function isScavengerInstalled() {
  return fs.existsSync(path.join(__dirname, 'scavenger-store.js'));
}

function buildWhatsPlayingFeed({
  presence = null,
  feudActive = false,
  feudPhase = 'idle',
  sketchActive = false,
  toyboxPresence = null,
} = {}) {
  const onlineChars = Array.isArray(presence?.onlineChars) ? presence.onlineChars : [];
  const items = [];

  for (const person of onlineChars.slice(0, 12)) {
    const act = String(person.activity || 'village').toLowerCase();
    let activityLabel = person.placeName ? `exploring ${person.placeName}` : 'in the Village';
    let emoji = '🎄';
    let joinAction = 'watch-village';
    let joinLabel = 'Join';

    if (act === 'feud') {
      activityLabel = feudPhase === 'lobby' ? 'gathering for Family Feud' : 'playing Holiday Family Feud';
      emoji = '🎯';
      joinAction = 'open-feud';
      joinLabel = feudActive ? 'Join Feud' : 'Open Feud';
    } else if (act === 'sketch' && sketchActive) {
      activityLabel = "playing Santa's Sketch & Guess";
      emoji = '🎨';
      joinAction = 'open-sketch';
      joinLabel = 'Join Sketch';
    } else if (act === 'scavenger') {
      activityLabel = 'on the Christmas Scavenger Hunt';
      emoji = '🧭';
      joinAction = 'open-scavenger';
      joinLabel = 'Join Hunt';
    } else if (act === 'games') {
      activityLabel = 'picking a game in the Games Room';
      emoji = '🎲';
      joinAction = 'stay-games';
      joinLabel = 'Here';
    } else if (act === 'tree') {
      activityLabel = 'decorating Our Family Christmas Tree';
      emoji = '🎄';
      joinAction = 'open-tree';
      joinLabel = 'Visit Tree';
    } else if (act === 'play') {
      activityLabel = 'ready to throw snowballs & play';
      emoji = '❄️';
      joinAction = 'open-snowball';
      joinLabel = 'Play';
    }

    items.push({
      charId: person.id,
      name: person.name || 'Family Member',
      avatarUrl: person.avatarUrl || person.heroUrl || '',
      activity: act,
      emoji,
      activityLabel,
      joinAction,
      joinLabel,
    });
  }

  // Append active family-scoped Magical Toy Garage players (ONLY rooms belonging to THIS family!)
  if (toyboxPresence && toyboxPresence.enabled && Array.isArray(toyboxPresence.rooms)) {
    for (const room of toyboxPresence.rooms.slice(0, 3)) {
      for (const player of (room.players || []).slice(0, 4)) {
        items.push({
          charId: '',
          name: player.name || 'Family Driver',
          avatarUrl: '',
          activity: 'toybox',
          emoji: '🚗',
          activityLabel: player.isDriver ? 'driving in the Magical Toy Garage' : 'playing in the Magical Toy Garage',
          joinAction: 'join-toybox',
          joinLabel: 'Join Garage',
          roomCode: room.roomCode,
        });
      }
    }
  }

  return items;
}

function buildGamesRoomSummary({
  slug,
  presence = null,
  feudState = null,
  recentActivityEvent = null,
  scavengerSummary = null,
  toyboxPresence = null,
  isHostOrAdmin = false,
  now = Date.now(),
} = {}) {
  const onlineChars = Array.isArray(presence?.onlineChars) ? presence.onlineChars : [];
  const toyboxPlayersTotal = Number(toyboxPresence?.totalPlayers || 0);
  const totalOnline = onlineChars.length + toyboxPlayersTotal;
  const tvCount = Number(presence?.tvs || 0);

  // 1. Holiday Family Feud (LIVE)
  const feudPhase = feudState?.phase || 'idle';
  const feudActive = Boolean(
    feudState &&
      feudState.active !== false &&
      feudPhase !== 'idle' &&
      feudPhase !== 'closed' &&
      (feudState.active === true || feudPhase !== 'lobby')
  );
  const feudGathering = Boolean(feudState && feudPhase === 'lobby' && feudState.active === true);
  const feudPlayers = onlineChars.filter((c) => c.activity === 'feud').length;
  let feudTeamMembers = 0;
  for (const t of feudState?.teams || []) {
    feudTeamMembers += Array.isArray(t.members) ? t.members.length : 0;
  }
  const feudCount = Math.max(feudPlayers, feudTeamMembers);

  // 2. Snowball Fights (LIVE)
  const recentSnowball = Boolean(
    recentActivityEvent &&
      recentActivityEvent.type === 'snowball' &&
      now - Number(recentActivityEvent.at || 0) <= 35_000
  );

  // 3. Christmas Dance Parties (LIVE)
  const recentDance = Boolean(
    recentActivityEvent &&
      recentActivityEvent.type === 'dance' &&
      now - Number(recentActivityEvent.at || 0) <= 35_000
  );

  // 4. Great Christmas Scavenger Hunt (LIVE)
  const scavengerLive = isScavengerInstalled();
  const scavFound = Number(scavengerSummary?.foundCount || 0);
  const scavTotal = Number(scavengerSummary?.totalCount || 62);
  const scavEarned = Number(scavengerSummary?.earnedOrnamentsCount || 0);
  const scavExplorers = onlineChars.filter((c) => c.activity === 'scavenger').length;
  const recentScavenger = Boolean(
    recentActivityEvent &&
      recentActivityEvent.type === 'scavenger' &&
      now - Number(recentActivityEvent.at || 0) <= 45_000
  );

  // 5. Santa's Sketch & Guess (LIVE once lib/sketch-engine.js is merged!)
  const sketchState = sketchBridge.getLiveSketchState(slug);
  const sketchOnline = onlineChars.filter((c) => c.activity === 'sketch').length;
  const sketchCount = Math.max(Number(sketchState.playerCount || 0), sketchOnline);

  // 6. Magical Toy Garage / Toybox Stunt & Trap Lab (LIVE only when enabled; strictly family-scoped rooms!)
  const toyboxEnabled = toyboxLaunch.isToyboxLaunchEnabled();
  const toyboxActiveRooms = toyboxEnabled && Array.isArray(toyboxPresence?.rooms) ? toyboxPresence.rooms : [];
  const toyboxLiveRoomCode = toyboxPresence?.joinableRoomCode || toyboxActiveRooms[0]?.roomCode || null;
  const toyboxLive = Boolean(toyboxEnabled && toyboxActiveRooms.length > 0 && toyboxPlayersTotal > 0);

  const allGames = [
    {
      id: 'feud',
      title: 'Holiday Feud',
      subtitle: 'Team North Pole vs. Team Wonderland • Classic Holiday Survey Showdown',
      emoji: '🎯',
      artwork: '/assets/scenes/feud-stage.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: 'live',
      available: true,
      isActiveNow: feudActive || feudPlayers > 0,
      activeBadge: feudActive
        ? feudGathering
          ? `🟢 Gathering Players (${feudCount})`
          : `🔴 Live Round (${feudCount || totalOnline || 1} in studio)`
        : feudPlayers > 0
          ? `🟢 ${feudPlayers} ${feudPlayers === 1 ? 'Player' : 'Players'} in Feud`
          : '🟢 Ready to Play',
      playersLabel: '1–20+ Players (or Solo Practice)',
      soloPlayable: true,
      soloLabel: '✅ Play solo or with teams',
      tvRequirement: '📱 Phone Only or Optional Big Screen TV',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Living rooms near & far',
      inviteReason: 'feud',
      actions: {
        primary: feudActive || feudPlayers > 0 ? 'Join Game' : 'Play Now',
        primaryAction: 'open-feud',
        canWatch: true,
        watchLabel: 'Watch Game',
        watchAction: 'watch-feud',
        canInvite: true,
      },
      howToPlay: [
        'Tap Play Now (or Join Game if a round is already running) right on your phone.',
        'Pick a team — or tap Solo Practice to flip classic holiday survey boards on your own.',
        'Buzz in and type your best holiday answers! Leaving on your phone never ends the game for everyone else.',
      ],
      notes: 'Includes big-screen TV game show mode, deterministic answer matching, and solo practice anytime.',
    },
    {
      id: 'sketch',
      title: "Santa's Sketch & Guess",
      subtitle: 'Holiday Pictionary on your phones — turn drawings into Christmas Tree Ornaments!',
      emoji: '🎨',
      artwork: '/assets/scenes/interior.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: sketchState.installed ? 'live' : 'hidden',
      available: Boolean(sketchState.installed),
      isActiveNow: Boolean(sketchState.installed && (sketchState.active || sketchOnline > 0)),
      activeBadge: sketchState.installed
        ? sketchState.active
          ? `🔴 Live Round (${sketchCount || 1} playing)`
          : sketchOnline > 0
            ? `🟢 ${sketchOnline} in Drawing Parlor`
            : '🟢 Ready to Draw'
        : 'Hidden',
      playersLabel: '1–20+ Players (Beat Santa or Team Co-op)',
      soloPlayable: true,
      soloLabel: '✅ Beat Santa solo or play together',
      tvRequirement: '📱 Phone-First (No TV Required)',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Live strokes across households',
      inviteReason: 'sketch',
      modesPreview: ['Kids Mode', 'Party Chaos', 'All-Ages Mix', 'Beat Santa', 'Co-op vs. Santa'],
      actions: {
        primary: sketchState.active || sketchOnline > 0 ? 'Join Game' : 'Play Now',
        primaryAction: 'open-sketch',
        canWatch: true,
        watchLabel: 'Watch Game',
        watchAction: 'watch-sketch',
        canInvite: true,
      },
      howToPlay: [
        'One player gets a secret holiday word and draws with their finger right on their phone — no TV required!',
        'Everyone else sees the brushstrokes live and races to guess (individually, against Santa, or together in Co-op!).',
        'After any round, save the original drawing, add it to the Picture Book, or hang it on the Community Christmas Tree!',
      ],
      notes: 'Includes Kids Mode, Party Chaos, All-Ages Mix, Beat Santa, and Co-op vs. Santa.',
    },
    {
      id: 'snowball',
      title: 'Snowball Fights',
      subtitle: 'Toss snowballs phone-to-phone across households or live on the Big Screen',
      emoji: '❄️',
      artwork: '/assets/scenes/village.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: 'live',
      available: true,
      isActiveNow: recentSnowball || totalOnline >= 2,
      activeBadge: recentSnowball
        ? '❄️ Snowball Rally Happening!'
        : totalOnline >= 2
          ? `🟢 ${totalOnline} Guests Online Now`
          : '🟢 Ready Solo or Live',
      playersLabel: '1–30+ Players (or vs. Frosty)',
      soloPlayable: true,
      soloLabel: '✅ Play solo anytime (Frosty & miniatures)',
      tvRequirement: '📱 Works on Phones Alone (TV Optional)',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Real-time across any distance',
      inviteReason: 'snowball',
      actions: {
        primary: recentSnowball ? 'Join Snowball Fight' : 'Throw a Snowball',
        primaryAction: 'open-snowball',
        canWatch: true,
        watchLabel: 'Watch Village',
        watchAction: 'watch-village',
        canInvite: true,
      },
      howToPlay: [
        'Choose any character in the village (green dot = online right now!) or Frosty the Snowman.',
        'Tap Throw Snowball — watch the miniature showdown right on your phone and on every connected TV.',
        'When someone hits you, tap the big red Throw Back button to start a live Rally!',
      ],
      notes: 'Works whether your friend is online on their phone or waiting in the village.',
    },
    {
      id: 'dance',
      title: 'Christmas Dance Parties',
      subtitle: 'Village-wide holiday choreography synchronized across phones and TVs',
      emoji: '💃',
      artwork: '/assets/scenes/nashville.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: 'live',
      available: true,
      isActiveNow: recentDance,
      activeBadge: recentDance ? '🕺 Dance Party Happening Now!' : '🟢 Ready Anytime',
      playersLabel: '1–60 Characters Together',
      soloPlayable: true,
      soloLabel: '✅ Start solo or whole village',
      tvRequirement: '📱 Phone Controls + Best with Sound / TV',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Synchronized on every TV',
      inviteReason: 'dance',
      actions: {
        primary: recentDance ? 'Join Dance Party' : 'Start Dance Party',
        primaryAction: 'start-dance',
        secondaryLabel: '🎄 Village Jig',
        secondaryAction: 'start-ceili',
        canWatch: true,
        watchLabel: 'Watch Stage',
        watchAction: 'watch-village',
        canInvite: true,
      },
      howToPlay: [
        'Tap Start Dance Party for the North Pole Opry Stomp or kick off a Village Jig!',
        'Every character in the village joins the choreography in sync across every connected device.',
        'Tap Invite Guests to bring everyone straight to the dance floor.',
      ],
      notes: 'Synchronized multi-beat village dance choreography with finale poses.',
    },
    {
      id: 'scavenger',
      title: 'Christmas Village Scavenger Hunt',
      subtitle: 'Search 13 snowy districts & cozy rooms for 26 hidden holiday treasures',
      emoji: '🧭',
      artwork: '/assets/scenes/workshop.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: scavengerLive ? 'live' : 'hidden',
      available: scavengerLive,
      isActiveNow: Boolean(scavengerLive && (recentScavenger || scavExplorers > 0)),
      activeBadge: !scavengerLive
        ? 'Hidden'
        : recentScavenger || scavExplorers > 0
          ? `✨ Exploring Now (${scavFound}/${scavTotal})`
          : scavFound > 0
            ? `📘 ${scavFound} / ${scavTotal} Treasures Found`
            : `🟢 ${scavTotal} Treasures Ready`,
      playersLabel: '1–60 Explorers (Shared Village Passport)',
      soloPlayable: true,
      soloLabel: '✅ Explore solo or together at your own pace',
      tvRequirement: '📱 Phone or Desktop (TV Optional)',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Shared across every device',
      inviteReason: 'scavenger',
      actions: {
        primary: scavFound > 0 ? 'Continue Passport' : 'Open Passport',
        primaryAction: 'open-scavenger',
        canWatch: true,
        watchLabel: 'Community Tree',
        watchAction: 'open-tree',
        canInvite: true,
      },
      howToPlay: [
        'Open the Village Passport to see clues across Gingerbread Lane, Toy Workshop, North Pole Express, Starlight Rink, Alpine Chalet, and cozy interiors.',
        'Tap glowing golden stars in any village scene to earn stamps and unlock 4 Earned Location Ornaments for the Community Tree.',
        'Find 10 treasures together to unlock the Collaborative Community Tree Lighting celebration!',
      ],
      notes:
        scavEarned > 0
          ? `${scavFound} of ${scavTotal} village treasures found & ${scavEarned} regional ornaments unlocked!`
          : '26 hand-crafted discoveries, passport stamps, and Collaborative Tree Lighting.',
    },
    {
      id: 'toybox',
      title: 'External Toy Garage (Optional Adapter)',
      subtitle: 'Optional signed-launch integration adapter for compatible external web games',
      emoji: '🚗',
      artwork: '/assets/scenes/ranch.jpg',
      fallbackArtwork: '/assets/scenes/village.jpg',
      status: toyboxEnabled ? 'live' : 'hidden',
      available: toyboxEnabled,
      isActiveNow: toyboxLive,
      activeBadge: !toyboxEnabled
        ? 'Hidden'
        : toyboxLive
          ? `🔴 External Room Live (${toyboxPlayersTotal} playing)`
          : '🟢 Ready to Launch',
      playersLabel: '1–4 Players (Optional External Integration)',
      soloPlayable: true,
      soloLabel: '✅ Solo or multiplayer (when configured)',
      tvRequirement: '📱 Phone, Gamepad, Laptop or TV',
      multiHousehold: true,
      multiHouseholdLabel: '🌎 Synchronized across households',
      inviteReason: 'toybox',
      roomCode: toyboxLiveRoomCode,
      familyRoomCount: toyboxActiveRooms.length,
      externalUrlExposed: false,
      actions: {
        primary: toyboxLive ? 'Join Room' : 'Play Now',
        primaryAction: toyboxLive ? 'join-toybox' : 'open-toybox',
        canWatch: true,
        watchLabel: 'Watch Game',
        watchAction: 'watch-toybox',
        canInvite: true,
      },
      howToPlay: [
        'Tap Play Now (or Join Room if a village room is running) to launch via a signed short-lived token.',
        'Switch roles anytime or watch live as a spectator, and tap Return to Holiday World to jump right back.',
        'Disabled and hidden by default until TOYBOX_LAUNCH_ENABLED=true, TOYBOX_APP_URL, and TOYBOX_INTEGRATION_SECRET are configured.',
      ],
      notes: toyboxLive
        ? `${toyboxPlayersTotal} ${toyboxPlayersTotal === 1 ? 'relative is' : 'relatives are'} driving right now — jump in with phone or Bluetooth controller, or watch live!`
        : 'Supports phone touch driving, Bluetooth gamepads (Xbox / PlayStation / Switch Pro), silly traps, role switching, and one-tap return to our village.',
    },
  ];

  // CRITICAL: Hide unfinished / unconfigured integrations from family visitors! Zero dead buttons!
  const games = allGames.filter((g) => g.available === true);
  const hiddenIntegrations = allGames
    .filter((g) => !g.available)
    .map((g) => ({
      id: g.id,
      title: g.title,
      status: 'hidden-until-ready',
      reason:
        g.id === 'sketch'
          ? 'Awaiting merge of lib/sketch-engine.js from Pictionary session.'
          : g.id === 'toybox'
            ? 'Hidden until TOYBOX_LAUNCH_ENABLED=true, TOYBOX_APP_URL, and TOYBOX_INTEGRATION_SECRET are configured.'
            : 'Integration module not installed.',
    }));

  const whatsPlayingNow = buildWhatsPlayingFeed({
    presence,
    feudActive,
    feudPhase,
    sketchActive: Boolean(sketchState.installed),
    toyboxPresence: toyboxEnabled ? toyboxPresence : null,
  });

  const liveCount = games.length;
  const activeNowCount = games.filter((g) => g.isActiveNow).length;

  const result = {
    slug,
    generatedAt: now,
    totalOnline,
    tvCount,
    liveCount,
    activeNowCount,
    whatsPlayingNow,
    capabilities: {
      feud: true,
      snowball: true,
      dance: true,
      scavenger: scavengerLive,
      sketch: Boolean(sketchState.installed),
      toyboxLaunchEnabled: toyboxEnabled,
    },
    toyboxPresence: toyboxEnabled ? toyboxPresence : null,
    games,
  };

  if (isHostOrAdmin) {
    result.hiddenIntegrations = hiddenIntegrations;
  }

  return result;
}

module.exports = {
  buildGamesRoomSummary,
  isScavengerInstalled,
};
