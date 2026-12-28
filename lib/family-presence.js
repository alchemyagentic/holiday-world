'use strict';

/**
 * Real-time virtual presence, "Take Me to Everyone" gathering summary,
 * and authenticated "Invite Family" manager for Christmas World.
 *
 * Privacy & truthfulness guarantees:
 * - Virtual Christmas World locations ONLY (never device GPS / physical location).
 * - Counts ONLY live connected WebSocket clients as active/online participants
 *   (disconnected/saved miniatures parked in a district are tracked separately as savedCharCount).
 * - Deduplicates multiple tabs/devices controlling the same character so nobody is double-counted.
 * - Zero external messaging, SMS, email, push permissions, or paid AI calls.
 */

const INVITE_TTL_MS = 3 * 60 * 1000; // 3 minutes before an unanswered invite expires
const INVITE_PAIR_COOLDOWN_MS = 20 * 1000; // Prevent duplicate pings to the same person/place
const INVITE_SENDER_WINDOW_MS = 60 * 1000;
const INVITE_SENDER_MAX_PER_MIN = 8;

const BASE_INVITE_REASONS = Object.freeze([
  { id: 'join', emoji: '👋', label: 'Come join me!' },
  { id: 'games', emoji: '🎲', label: "Let's play in the Games Room!" },
  { id: 'feud', emoji: '🎯', label: "Let's play Family Feud!" },
  { id: 'scavenger', emoji: '🧭', label: "Let's hunt for Christmas treasures!" },
  { id: 'snowball', emoji: '❄️', label: 'Snowball fight!' },
  { id: 'dance', emoji: '💃', label: 'Come dance!' },
  { id: 'picture', emoji: '📸', label: "Let's take a picture!" },
  { id: 'santa', emoji: '🎅', label: 'Come see Santa!' },
  { id: 'tree', emoji: '🎄', label: 'Come decorate the family tree with me!' },
  { id: 'explore', emoji: '🗺️', label: 'Come see this place!' },
  { id: 'celebrate', emoji: '🥂', label: 'Come celebrate!' },
]);

const SKETCH_INVITE_REASON = Object.freeze({
  id: 'sketch',
  emoji: '🎨',
  label: "Let's play Santa's Sketch & Guess!",
});

const TOYBOX_INVITE_REASON = Object.freeze({
  id: 'toybox',
  emoji: '🚗',
  label: "Let's race in the Magical Toy Garage!",
});

const INVITE_REASONS = BASE_INVITE_REASONS;
const ALL_INVITE_REASON_MAP = new Map(
  [...BASE_INVITE_REASONS, SKETCH_INVITE_REASON, TOYBOX_INVITE_REASON].map((r) => [r.id, r])
);

function getInviteReasons({ sketchInstalled = false, toyboxEnabled = false } = {}) {
  const out = [...BASE_INVITE_REASONS];
  if (sketchInstalled) out.push(SKETCH_INVITE_REASON);
  if (toyboxEnabled) out.push(TOYBOX_INVITE_REASON);
  return out;
}

function getInviteReason(reasonId) {
  return ALL_INVITE_REASON_MAP.get(String(reasonId || '').trim().toLowerCase()) || BASE_INVITE_REASONS[0];
}

function formatPeopleList(people, maxNames = 2) {
  const names = (people || []).map((p) => p.name).filter(Boolean);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  const shown = names.slice(0, maxNames);
  const rest = names.length - shown.length;
  return `${shown.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
}

function resolvePlaceInfo(districts, districtId, interiorId, fallbackSpot) {
  const list = Array.isArray(districts) ? districts : [];
  const defaultDist = list[0] || { id: 'gingerbread', name: 'Gingerbread Lane', emoji: '🏠', interiors: [] };
  const targetDistId = String(districtId || fallbackSpot?.districtId || defaultDist.id || 'gingerbread').trim();
  const dist =
    list.find((d) => d.id === targetDistId) ||
    list.find((d) => (d.interiors || []).some((r) => r.id === interiorId)) ||
    defaultDist;

  let room = null;
  const wantedRoomId = String(interiorId || '').trim();
  if (wantedRoomId) {
    room = (dist.interiors || []).find((r) => r.id === wantedRoomId) || null;
    if (!room) {
      for (const d of list) {
        const found = (d.interiors || []).find((r) => r.id === wantedRoomId);
        if (found) {
          return {
            districtId: d.id,
            districtName: d.shortName || d.name || d.id,
            districtEmoji: d.emoji || '🎄',
            districtImage: d.image || '',
            interiorId: found.id,
            interiorName: found.name || found.id,
            interiorEmoji: found.emoji || '🔥',
            interiorImage: found.image || d.image || '',
            displayName: found.name || d.shortName || d.name,
            displayEmoji: found.emoji || d.emoji || '🎄',
            displayImage: found.image || d.image || '',
          };
        }
      }
    }
  }

  return {
    districtId: dist.id,
    districtName: dist.shortName || dist.name || dist.id,
    districtEmoji: dist.emoji || '🎄',
    districtImage: dist.image || '',
    interiorId: room ? room.id : '',
    interiorName: room ? room.name || room.id : '',
    interiorEmoji: room ? room.emoji || '🔥' : '',
    interiorImage: room ? room.image || dist.image || '' : '',
    displayName: room ? room.name || dist.shortName || dist.name : dist.shortName || dist.name || dist.id,
    displayEmoji: room ? room.emoji || dist.emoji || '🔥' : dist.emoji || '🎄',
    displayImage: room ? room.image || dist.image || '' : dist.image || '',
  };
}

/**
 * Compute truthful, deduplicated real-time family presence & gatherings from live WS sockets.
 */
function buildVillagePresence({
  slug,
  village,
  districts = [],
  clients = [],
  familySpot = null,
  feudState = null,
  recentActivityEvent = null,
  now = Date.now(),
}) {
  const chars = Array.isArray(village?.characters) ? village.characters : [];
  const charById = new Map(chars.map((c) => [c.id, c]));
  const distList = Array.isArray(districts) ? districts : [];

  let tvs = 0;
  let phones = 0;
  let viewers = 0;
  let welcomeViewers = 0;
  let total = 0;

  // Deduplicate active participants by charId (or spectator session key when un-identified).
  const activePeopleMap = new Map();
  const activeTvs = [];
  const spectatorSessions = new Map();

  for (const client of clients) {
    if (!client || client.readyState !== 1 || client.villageSlug !== slug) continue;
    total += 1;

    const cType = client.clientType || 'viewer';
    if (cType === 'tv') tvs += 1;
    else if (cType === 'phone') phones += 1;
    else if (cType === 'welcome') welcomeViewers += 1;
    else viewers += 1;

    // Visitors browsing the Family Welcome card haven't entered a village location yet;
    // don't count them as standing inside Gingerbread Lane!
    if (cType === 'welcome') continue;

    const place = resolvePlaceInfo(
      distList,
      client.locDistrictId || familySpot?.districtId,
      client.locInteriorId || (client.locDistrictId ? '' : familySpot?.interiorId),
      familySpot
    );
    const activity = String(client.locActivity || 'village').trim();
    const lastLocAt = Number(client.lastLocAt || client.connectedAt || now);

    if (cType === 'tv') {
      activeTvs.push({
        sessionId: client.presenceSessionId || `tv-${activeTvs.length + 1}`,
        districtId: place.districtId,
        districtName: place.districtName,
        interiorId: place.interiorId,
        interiorName: place.interiorName,
        activity,
        isPresentation: Boolean(client.isPresentation),
      });
      continue;
    }

    const cid = String(client.activeCharId || '').trim();
    const ch = cid ? charById.get(cid) : null;

    if (ch) {
      const existing = activePeopleMap.get(ch.id);
      // Prefer the most recently active non-welcome device when someone has multiple tabs/devices open.
      const incomingScore = (activity === 'welcome' ? 0 : 10) + (cType === 'phone' ? 2 : 1);
      if (!existing) {
        activePeopleMap.set(ch.id, {
          id: ch.id,
          name: ch.name,
          subjectType: ch.subjectType || 'person',
          avatarUrl: ch.heroUrl || ch.frames?.idle || '',
          districtId: place.districtId,
          districtName: place.districtName,
          districtEmoji: place.districtEmoji,
          interiorId: place.interiorId,
          interiorName: place.interiorName,
          interiorEmoji: place.interiorEmoji,
          displayPlaceName: place.displayName,
          displayPlaceEmoji: place.displayEmoji,
          activity,
          deviceCount: 1,
          clientTypes: [cType],
          lastLocAt,
          _score: incomingScore,
          isSpectator: false,
        });
      } else {
        existing.deviceCount += 1;
        if (!existing.clientTypes.includes(cType)) existing.clientTypes.push(cType);
        if (incomingScore > existing._score || (incomingScore === existing._score && lastLocAt >= existing.lastLocAt)) {
          existing.districtId = place.districtId;
          existing.districtName = place.districtName;
          existing.districtEmoji = place.districtEmoji;
          existing.interiorId = place.interiorId;
          existing.interiorName = place.interiorName;
          existing.interiorEmoji = place.interiorEmoji;
          existing.displayPlaceName = place.displayName;
          existing.displayPlaceEmoji = place.displayEmoji;
          existing.activity = activity;
          existing.lastLocAt = lastLocAt;
          existing._score = incomingScore;
        }
      }
    } else {
      // Connected human visitor who hasn't claimed/picked a character yet (safe spectator!).
      const specKey = String(client.presenceSessionId || client.feudClientId || `guest-${total}`);
      if (!spectatorSessions.has(specKey)) {
        spectatorSessions.set(specKey, {
          id: `spectator:${specKey}`,
          name: 'Family Guest',
          subjectType: 'spectator',
          avatarUrl: '',
          districtId: place.districtId,
          districtName: place.districtName,
          districtEmoji: place.districtEmoji,
          interiorId: place.interiorId,
          interiorName: place.interiorName,
          interiorEmoji: place.interiorEmoji,
          displayPlaceName: place.displayName,
          displayPlaceEmoji: place.displayEmoji,
          activity,
          deviceCount: 1,
          isSpectator: true,
        });
      } else {
        spectatorSessions.get(specKey).deviceCount += 1;
      }
    }
  }

  const onlineChars = [...activePeopleMap.values()].map(({ _score, ...clean }) => clean);
  const spectators = [...spectatorSessions.values()];

  // Compute saved/parked miniatures per district cleanly separated from live active people.
  const savedCountByDistrict = {};
  for (let i = 0; i < distList.length; i++) {
    savedCountByDistrict[distList[i].id] = 0;
  }
  for (const ch of chars) {
    const idx = Math.max(0, Math.min(Math.max(0, distList.length - 1), Math.floor(Number(ch.x || 0) / 100)));
    const d = distList[idx];
    if (d) savedCountByDistrict[d.id] = (savedCountByDistrict[d.id] || 0) + 1;
  }

  // Group live active participants & TVs by destination and nested room.
  const byLocation = {};
  for (const d of distList) {
    const roomsMap = {};
    for (const r of d.interiors || []) {
      roomsMap[r.id] = {
        id: r.id,
        name: r.name || r.id,
        emoji: r.emoji || '🔥',
        activePeople: [],
        activeCount: 0,
        spectatorCount: 0,
        tvCount: 0,
      };
    }
    byLocation[d.id] = {
      districtId: d.id,
      districtName: d.shortName || d.name || d.id,
      emoji: d.emoji || '🎄',
      image: d.image || '',
      activePeople: [],
      activeCount: 0,
      spectatorCount: 0,
      tvCount: 0,
      savedCharCount: savedCountByDistrict[d.id] || 0,
      rooms: roomsMap,
    };
  }

  for (const person of onlineChars) {
    const bucket = byLocation[person.districtId];
    if (!bucket) continue;
    bucket.activePeople.push({
      id: person.id,
      name: person.name,
      avatarUrl: person.avatarUrl,
      subjectType: person.subjectType,
      interiorId: person.interiorId,
      interiorName: person.interiorName,
      activity: person.activity,
      deviceCount: person.deviceCount,
    });
    bucket.activeCount += 1;
    if (person.interiorId && bucket.rooms[person.interiorId]) {
      bucket.rooms[person.interiorId].activePeople.push({
        id: person.id,
        name: person.name,
        avatarUrl: person.avatarUrl,
        subjectType: person.subjectType,
        activity: person.activity,
      });
      bucket.rooms[person.interiorId].activeCount += 1;
    }
  }

  for (const spec of spectators) {
    const bucket = byLocation[spec.districtId];
    if (!bucket) continue;
    bucket.spectatorCount += 1;
    if (spec.interiorId && bucket.rooms[spec.interiorId]) {
      bucket.rooms[spec.interiorId].spectatorCount += 1;
    }
  }

  for (const tv of activeTvs) {
    const bucket = byLocation[tv.districtId];
    if (!bucket) continue;
    bucket.tvCount += 1;
    if (tv.interiorId && bucket.rooms[tv.interiorId]) {
      bucket.rooms[tv.interiorId].tvCount += 1;
    }
  }

  // Build truthful live gatherings for "Take Me to Everyone".
  const gatherings = [];

  // 1. Active Family Feud game takes priority ONLY when a game/lobby is genuinely live!
  const feudPhase = feudState?.phase || 'idle';
  const isFeudActive = Boolean(
    feudState &&
      feudState.active !== false &&
      feudPhase !== 'idle' &&
      feudPhase !== 'closed' &&
      (feudState.active === true || feudPhase !== 'lobby')
  );
  if (isFeudActive) {
    const feudOnlinePeople = onlineChars.filter((p) => p.activity === 'feud');
    const feudTvs = activeTvs.filter((t) => t.activity === 'feud').length;
    const teamPlayers = [];
    for (const t of feudState.teams || []) {
      for (const m of t.members || []) {
        const ch = charById.get(m.id);
        if (ch && !teamPlayers.some((x) => x.id === ch.id)) {
          teamPlayers.push({ id: ch.id, name: ch.name, avatarUrl: ch.heroUrl || ch.frames?.idle || '' });
        }
      }
    }
    const participants = feudOnlinePeople.length ? feudOnlinePeople : teamPlayers;
    gatherings.push({
      id: 'activity:feud',
      kind: 'feud',
      activity: 'feud',
      label: 'Family Feud',
      emoji: '🎯',
      headline:
        feudPhase === 'lobby'
          ? 'Family Feud is gathering players right now!'
          : "There's a Family Feud game happening right now!",
      subline: participants.length
        ? `${formatPeopleList(participants)} ${participants.length === 1 ? 'is' : 'are'} at the Feud board`
        : 'Jump in to play or cheer from the sidelines',
      cta: feudPhase === 'lobby' ? 'Join Family Feud' : 'Come Watch & Play',
      activeCount: Math.max(feudOnlinePeople.length, participants.length),
      tvCount: feudTvs,
      participants: participants.slice(0, 8),
      districtId: familySpot?.districtId || distList[0]?.id || 'gingerbread',
      interiorId: '',
    });
  }

  // 1b. Live Santa's Sketch & Guess gathering when active or players are drawing/guessing!
  const sketchOnlinePeople = onlineChars.filter((p) => p.activity === 'sketch');
  const sketchTvs = activeTvs.filter((t) => t.activity === 'sketch').length;
  if (sketchOnlinePeople.length > 0 || sketchTvs > 0) {
    gatherings.push({
      id: 'activity:sketch',
      kind: 'sketch',
      activity: 'sketch',
      label: "Santa's Sketch & Guess",
      emoji: '🎨',
      image: '/assets/scenes/village.jpg',
      headline: sketchOnlinePeople.length
        ? `${formatPeopleList(sketchOnlinePeople)} ${sketchOnlinePeople.length === 1 ? 'is' : 'are'} playing Santa’s Sketch & Guess!`
        : 'Santa’s Sketch & Guess is up on the Big Screen!',
      subline: 'Draw on your phone, guess live together, or watch from any household',
      cta: 'Join Sketch & Guess',
      activeCount: sketchOnlinePeople.length,
      tvCount: sketchTvs,
      participants: sketchOnlinePeople.slice(0, 8),
      districtId: familySpot?.districtId || distList[0]?.id || 'gingerbread',
      interiorId: '',
    });
  }

  // 1c. Live Games Room gathering when relatives are browsing or picking a game together
  const gamesRoomPeople = onlineChars.filter((p) => p.activity === 'games');
  const gamesRoomTvs = activeTvs.filter((t) => t.activity === 'games').length;
  if (gamesRoomPeople.length > 0 || gamesRoomTvs > 0) {
    gatherings.push({
      id: 'activity:games',
      kind: 'games',
      activity: 'games',
      label: 'Family Games Room',
      emoji: '🎲',
      image: '/assets/scenes/interior.jpg',
      headline: gamesRoomPeople.length
        ? `${formatPeopleList(gamesRoomPeople)} ${gamesRoomPeople.length === 1 ? 'is' : 'are'} in the Family Games Room!`
        : 'The Family Games Room is open on the Big Screen!',
      subline: 'Family Feud, Snowball Fights, Dance Parties & Scavenger Hunt',
      cta: 'Visit Games Room',
      activeCount: gamesRoomPeople.length,
      tvCount: gamesRoomTvs,
      participants: gamesRoomPeople.slice(0, 8),
      districtId: familySpot?.districtId || distList[0]?.id || 'gingerbread',
      interiorId: '',
    });
  }

  // 1c-bis. Live Great Christmas Scavenger Hunt gathering
  const scavOnlinePeople = onlineChars.filter((p) => p.activity === 'scavenger');
  const scavTvs = activeTvs.filter((t) => t.activity === 'scavenger').length;
  if (scavOnlinePeople.length > 0 || scavTvs > 0) {
    gatherings.push({
      id: 'activity:scavenger',
      kind: 'scavenger',
      activity: 'scavenger',
      label: 'Christmas Village Scavenger Hunt',
      emoji: '🧭',
      image: '/assets/scenes/workshop.jpg',
      headline: scavOnlinePeople.length
        ? `${formatPeopleList(scavOnlinePeople)} ${scavOnlinePeople.length === 1 ? 'is' : 'are'} hunting for holiday treasures!`
        : 'The Christmas Scavenger Hunt is open on the Big Screen!',
      subline: 'Find hidden holiday treasures across the village to earn Tree ornaments',
      cta: 'Open Village Passport',
      activeCount: scavOnlinePeople.length,
      tvCount: scavTvs,
      participants: scavOnlinePeople.slice(0, 8),
      districtId: familySpot?.districtId || distList[0]?.id || 'gingerbread',
      interiorId: '',
    });
  }

  // 1d. Live Community Christmas Tree gathering when visitors or a TV are decorating/exploring the tree
  const treeOnlinePeople = onlineChars.filter((p) => p.activity === 'tree');
  const treeSpecs = spectators.filter((s) => s.activity === 'tree');
  const treeTvs = activeTvs.filter((t) => t.activity === 'tree').length;
  if (treeOnlinePeople.length > 0 || treeSpecs.length > 0 || treeTvs > 0) {
    const headline =
      treeOnlinePeople.length > 0
        ? `${formatPeopleList(treeOnlinePeople)} ${treeOnlinePeople.length === 1 ? 'is' : 'are'} decorating the Community Christmas Tree!`
        : treeSpecs.length > 0
          ? `${treeSpecs.length} village ${treeSpecs.length === 1 ? 'guest is' : 'guests are'} visiting the Community Christmas Tree`
          : 'Big Screen TV is showing the Community Christmas Tree!';
    gatherings.push({
      id: 'activity:tree',
      kind: 'tree',
      activity: 'tree',
      label: 'Family Christmas Tree',
      emoji: '🎄',
      image: '/assets/scenes/village.jpg',
      headline,
      subline: 'Hang an ornament, hear Christmas messages & explore together',
      cta: 'Visit the Family Tree',
      activeCount: treeOnlinePeople.length,
      spectatorCount: treeSpecs.length,
      tvCount: treeTvs,
      participants: treeOnlinePeople.slice(0, 8),
      districtId: 'gingerbread',
      interiorId: '',
    });
  }

  // 2. Destination & Room live gatherings (only locations with actual active people, spectators, or TVs!)
  const recentDance =
    recentActivityEvent &&
    recentActivityEvent.type === 'dance' &&
    now - Number(recentActivityEvent.at || 0) <= 28_000;

  const locationGatherings = [];
  for (const loc of Object.values(byLocation)) {
    // Check nested rooms first if people are inside a specific room
    const roomEntries = Object.values(loc.rooms || {}).filter(
      (r) => r.activeCount > 0 || r.spectatorCount > 0 || r.tvCount > 0
    );
    const insidePeopleIds = new Set();
    for (const r of roomEntries) {
      r.activePeople.forEach((p) => insidePeopleIds.add(p.id));
      const totalHere = r.activeCount + r.spectatorCount;
      if (totalHere === 0 && r.tvCount === 0) continue;
      const peoplePhrase =
        r.activeCount > 0
          ? `${formatPeopleList(r.activePeople)} ${r.activeCount === 1 ? 'is' : 'are'} inside ${r.name}`
          : r.spectatorCount > 0
            ? `${r.spectatorCount} family ${r.spectatorCount === 1 ? 'guest is' : 'guests are'} inside ${r.name}`
            : `Big Screen TV is cozy inside ${r.name}`;
      locationGatherings.push({
        id: `room:${loc.districtId}:${r.id}`,
        kind: 'location',
        activity: 'village',
        districtId: loc.districtId,
        districtName: loc.districtName,
        interiorId: r.id,
        interiorName: r.name,
        label: r.name,
        emoji: r.emoji || loc.emoji || '🔥',
        image: loc.image || '',
        headline: peoplePhrase,
        subline: `${loc.districtName} • Cozy Room`,
        cta: 'Join Them',
        activeCount: r.activeCount,
        spectatorCount: r.spectatorCount,
        tvCount: r.tvCount,
        participants: r.activePeople.slice(0, 8),
        _weight: r.activeCount * 10 + r.spectatorCount * 4 + r.tvCount * 3,
      });
    }

    const outsidePeople = loc.activePeople.filter((p) => !insidePeopleIds.has(p.id));
    const outsideSpecs = Math.max(
      0,
      loc.spectatorCount - roomEntries.reduce((s, r) => s + r.spectatorCount, 0)
    );
    const outsideTvs = Math.max(
      0,
      loc.tvCount - roomEntries.reduce((s, r) => s + r.tvCount, 0)
    );
    if (outsidePeople.length > 0 || outsideSpecs > 0 || outsideTvs > 0) {
      const isDanceHere = recentDance && recentActivityEvent.districtId === loc.districtId;
      const headline = isDanceHere
        ? `Everyone's dancing at ${loc.districtName}!`
        : outsidePeople.length > 0
          ? `${formatPeopleList(outsidePeople)} ${outsidePeople.length === 1 ? 'is' : 'are'} at ${loc.districtName}`
          : outsideSpecs > 0
            ? `${outsideSpecs} family ${outsideSpecs === 1 ? 'guest is' : 'guests are'} exploring ${loc.districtName}`
            : `Big Screen TV is live at ${loc.districtName}`;
      locationGatherings.push({
        id: `district:${loc.districtId}`,
        kind: 'location',
        activity: isDanceHere ? 'dance' : 'village',
        districtId: loc.districtId,
        districtName: loc.districtName,
        interiorId: '',
        interiorName: '',
        label: loc.districtName,
        emoji: loc.emoji || '🎄',
        image: loc.image || '',
        headline,
        subline: outsideTvs > 0 ? `Live on ${outsideTvs} ${outsideTvs === 1 ? 'TV' : 'TVs'}` : 'Live in the village',
        cta: isDanceHere ? 'Join the Fun' : 'Join Them',
        activeCount: outsidePeople.length,
        spectatorCount: outsideSpecs,
        tvCount: outsideTvs,
        participants: outsidePeople.slice(0, 8),
        _weight: outsidePeople.length * 10 + outsideSpecs * 4 + outsideTvs * 3 + (isDanceHere ? 5 : 0),
      });
    }
  }

  locationGatherings.sort((a, b) => b._weight - a._weight);
  for (const lg of locationGatherings) {
    const { _weight, ...clean } = lg;
    gatherings.push(clean);
  }

  const primaryGathering = gatherings[0] || null;
  const otherGatherings = gatherings.slice(1, 6);

  return {
    tvs,
    phones,
    viewers,
    total,
    onlinePeopleCount: onlineChars.length,
    spectatorsCount: spectators.length,
    onlineChars: onlineChars.slice(0, 30),
    onlineNames: onlineChars.slice(0, 30).map((c) => c.name),
    onlineTvs: activeTvs,
    byLocation,
    gatherings,
    primaryGathering,
    otherGatherings,
    sharedSpot: familySpot
      ? resolvePlaceInfo(distList, familySpot.districtId, familySpot.interiorId, familySpot)
      : resolvePlaceInfo(distList, distList[0]?.id || 'gingerbread', '', null),
    updatedAt: now,
  };
}

/**
 * In-memory authenticated Invitation Manager (per-village, zero persistence clutter, auto-expiring).
 */
function createInviteManager() {
  const invitesByVillage = new Map();
  const pairCooldowns = new Map();
  const senderTimestamps = new Map();

  function getVillageMap(slug) {
    if (!invitesByVillage.has(slug)) invitesByVillage.set(slug, new Map());
    return invitesByVillage.get(slug);
  }

  function pruneExpired(slug, now = Date.now()) {
    const map = invitesByVillage.get(slug);
    if (!map) return [];
    const expired = [];
    for (const [id, inv] of map.entries()) {
      if (now >= inv.expiresAt) {
        inv.status = 'expired';
        expired.push(inv);
        map.delete(id);
      }
    }
    return expired;
  }

  function createInvite({
    slug,
    fromChar,
    fromSessionId,
    targetCharIds = [],
    toEveryone = false,
    place,
    reasonId = 'join',
    activity = 'village',
    onlineChars = [],
    now = Date.now(),
  }) {
    pruneExpired(slug, now);

    const senderKey = `${slug}:${fromChar?.id || fromSessionId || 'guest'}`;
    const recentSent = (senderTimestamps.get(senderKey) || []).filter((ts) => now - ts < INVITE_SENDER_WINDOW_MS);
    if (recentSent.length >= INVITE_SENDER_MAX_PER_MIN) {
      return {
        ok: false,
        status: 429,
        error: 'Give everyone a moment to answer your last invite first!',
      };
    }

    const onlineSet = new Set((onlineChars || []).map((c) => c.id));
    let resolvedTargets = [];
    if (toEveryone) {
      resolvedTargets = (onlineChars || [])
        .map((c) => c.id)
        .filter((id) => id && id !== fromChar?.id);
    } else {
      resolvedTargets = [...new Set((targetCharIds || []).map((x) => String(x || '').trim()).filter(Boolean))].filter(
        (id) => id !== fromChar?.id && onlineSet.has(id)
      );
    }

    if (resolvedTargets.length === 0) {
      return {
        ok: false,
        status: 400,
        code: 'NO_ONLINE_RECIPIENTS',
        error: 'No other family members are online right now — share the link or try again when someone joins!',
      };
    }

    // Deduplicate against pair cooldown (same sender + recipient + place within 20s)
    const placeKey = `${place.districtId}:${place.interiorId || ''}:${activity}`;
    const freshTargets = [];
    for (const tid of resolvedTargets) {
      const pKey = `${senderKey}->${tid}@${placeKey}`;
      const last = pairCooldowns.get(pKey) || 0;
      if (now - last >= INVITE_PAIR_COOLDOWN_MS) {
        freshTargets.push(tid);
      }
    }
    if (freshTargets.length === 0) {
      return {
        ok: false,
        status: 429,
        code: 'DUPLICATE_COOLDOWN',
        error: 'You already sent that invitation a moment ago — give them a few seconds to respond!',
      };
    }

    const reason = getInviteReason(reasonId);
    const id = `inv-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const invite = {
      id,
      slug,
      fromCharId: fromChar?.id || '',
      fromName: fromChar?.name || 'Family Member',
      fromAvatarUrl: fromChar?.heroUrl || fromChar?.frames?.idle || '',
      fromSessionId: fromSessionId || '',
      toEveryone: Boolean(toEveryone),
      targetCharIds: freshTargets,
      districtId: place.districtId,
      districtName: place.districtName,
      districtEmoji: place.districtEmoji,
      interiorId: place.interiorId || '',
      interiorName: place.interiorName || '',
      placeName: place.displayName,
      placeEmoji: place.displayEmoji,
      placeImage: place.displayImage || '',
      activity: String(activity || 'village'),
      reasonId: reason.id,
      reasonEmoji: reason.emoji,
      reasonLabel: reason.label,
      responses: {}, // charId -> { status: 'accepted' | 'declined', name, at }
      createdAt: now,
      expiresAt: now + INVITE_TTL_MS,
    };

    getVillageMap(slug).set(id, invite);
    for (const tid of freshTargets) {
      pairCooldowns.set(`${senderKey}->${tid}@${placeKey}`, now);
    }
    recentSent.push(now);
    senderTimestamps.set(senderKey, recentSent);

    return { ok: true, invite };
  }

  function respondToInvite({
    slug,
    inviteId,
    responderCharId,
    responderName,
    response,
    presence,
    now = Date.now(),
  }) {
    pruneExpired(slug, now);
    const map = invitesByVillage.get(slug);
    const invite = map ? map.get(String(inviteId || '')) : null;
    if (!invite) {
      return { ok: false, status: 410, code: 'EXPIRED', error: 'That invitation has already expired.' };
    }
    const cleanResp = response === 'accept' ? 'accepted' : 'declined';
    const key = String(responderCharId || `guest-${now}`);
    invite.responses[key] = {
      status: cleanResp,
      name: responderName || 'Family Member',
      at: now,
    };

    // Check truthfully whether the inviter is still online or has moved somewhere else!
    const inviterNow =
      invite.fromCharId && Array.isArray(presence?.onlineChars)
        ? presence.onlineChars.find((c) => c.id === invite.fromCharId) || null
        : null;

    const inviterOffline = Boolean(invite.fromCharId && !inviterNow);
    const inviterMoved = Boolean(
      inviterNow &&
        (inviterNow.districtId !== invite.districtId ||
          String(inviterNow.interiorId || '') !== String(invite.interiorId || ''))
    );

    return {
      ok: true,
      invite,
      response: cleanResp,
      inviterOffline,
      inviterMoved,
      inviterCurrentPlace: inviterNow
        ? {
            districtId: inviterNow.districtId,
            districtName: inviterNow.districtName,
            interiorId: inviterNow.interiorId || '',
            interiorName: inviterNow.interiorName || '',
            displayName: inviterNow.displayPlaceName || inviterNow.districtName,
          }
        : null,
    };
  }

  function listActiveInvitesForChar(slug, charId, now = Date.now()) {
    pruneExpired(slug, now);
    const map = invitesByVillage.get(slug);
    if (!map || !charId) return [];
    const out = [];
    for (const inv of map.values()) {
      if (inv.fromCharId === charId) continue;
      if (inv.targetCharIds.includes(charId) && !inv.responses[charId]) {
        out.push(inv);
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  return {
    INVITE_REASONS,
    INVITE_TTL_MS,
    createInvite,
    respondToInvite,
    listActiveInvitesForChar,
    pruneExpired,
  };
}

module.exports = {
  INVITE_REASONS,
  INVITE_TTL_MS,
  getInviteReasons,
  getInviteReason,
  formatPeopleList,
  resolvePlaceInfo,
  buildVillagePresence,
  createInviteManager,
};
