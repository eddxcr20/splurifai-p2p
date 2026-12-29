const AUDIO = /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav|wma|aiff?|alac)$/i;
const CHUNK = 512 * 1024;
const MAX_OFFERS = 5;
const DEVICE_SHARE = 0.8;
const HASH_ATTEMPTS = 3;
const FORMATS = {
  mp3: ["mp3", "mp3"],
  flac: ["flac", "flac"],
  ogg: ["ogg", "vorbis"],
  oga: ["ogg", "vorbis"],
  opus: ["ogg", "opus"],
  m4a: ["m4a", null],
  aac: ["aac", "aac"],
  wav: ["wav", "pcm"],
  wma: ["wma", "wma"],
  aif: ["aiff", "pcm"],
  aiff: ["aiff", "pcm"],
  alac: ["m4a", "alac"],
};

function normal(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function formatOf(path) {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return FORMATS[extension] ?? [extension, null];
}

function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function matches(file, song) {
  const haystack = ` ${normal(file.path)} `;
  const title = normal(song.title);
  if (title === "" || !haystack.includes(` ${title} `)) return false;
  const artists = (song.artists ?? []).map(normal).filter((artist) => artist !== "");
  return artists.length === 0 || artists.some((artist) => haystack.includes(` ${artist} `));
}

async function audioFiles() {
  const files = [];
  let cursor = null;
  while (true) {
    const page = await host.files.list(cursor === null ? {} : { cursor });
    files.push(...page.files.filter((file) => AUDIO.test(file.path)));
    cursor = page.next;
    if (cursor === null) return files;
  }
}

const MARKS = { friend: "shared", peda: "peda" };

async function sharedWithPeda(song) {
  return host.files.linked({ title: song.title, artists: song.artists ?? [], peda: true });
}

async function sharedWithFriends(song) {
  const artists = (song.artists ?? []).filter((artist) => normal(artist) !== "");
  if (artists.length === 0) return [];
  return host.files.linked({ title: song.title, artists, friend: true });
}

async function filesOfMine(song) {
  const linked = await host.files.linked({ title: song.title, artists: song.artists ?? [] });
  const named = (await audioFiles()).filter((file) => matches(file, song));
  const byPlace = new Map([...linked, ...named].map((file) => [`${file.folder}:${file.path}`, file]));
  return [...byPlace.values()].slice(0, MAX_OFFERS);
}

function placeOf(file) {
  return { folder: file.folder, path: file.path };
}

function unchanged(held, now) {
  return held.size === now.size && held.modifiedAt === now.modifiedAt;
}

async function keptHash(place) {
  const kept = await host.storage.get({ key: `hash:${place.folder}:${place.path}` });
  return kept === null ? null : JSON.parse(kept);
}

async function hashSteady(place, before, attempts) {
  const hash = await host.files.hash(place);
  const after = await host.files.stat(place);
  if (!unchanged(before, after)) return attempts > 1 ? hashSteady(place, after, attempts - 1) : null;
  const held = { size: after.size, modifiedAt: after.modifiedAt, hash };
  await host.storage.set({ key: `hash:${place.folder}:${place.path}`, value: JSON.stringify(held) });
  await host.storage.set({ key: `file:${hash}`, value: JSON.stringify(place) });
  return held;
}

async function hashOf(file) {
  const place = placeOf(file);
  const known = await keptHash(place);
  const now = await host.files.stat(place);
  if (known !== null && unchanged(known, now)) return known;
  return hashSteady(place, now, HASH_ATTEMPTS);
}

function filesFor(song, relation) {
  switch (relation) {
    case "own":
      return filesOfMine(song);
    case "peda":
      return sharedWithPeda(song);
    default:
      return sharedWithFriends(song);
  }
}

async function serveOffers(song, self, relation) {
  if (typeof song?.title !== "string" || song.title.trim() === "") host.fail("unsupported", "Falta el título");
  const offers = [];
  for (const file of await filesFor(song, relation)) {
    const [container, codec] = formatOf(file.path);
    const held = await hashOf(file);
    if (held === null) continue;
    const { hash } = held;
    if (relation !== "own") await host.storage.set({ key: `${MARKS[relation]}:${hash}`, value: relation });
    offers.push({
      hash,
      container,
      codec,
      size: held.size,
      fileName: baseName(file.path),
      provider: self.key,
      metered: self.metered,
      server: self.server,
    });
  }
  return { offers };
}

function gone() {
  return host.fail("notFound", "El dispositivo ya no tiene el archivo");
}

async function heldFile(hash, relation) {
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) host.fail("notFound", "Hash desconocido");
  if (relation !== "own" && (await host.storage.get({ key: `${MARKS[relation]}:${hash}` })) === null) host.fail("notFound", "Hash desconocido");
  const kept = await host.storage.get({ key: `file:${hash}` });
  if (kept === null) gone();
  const place = placeOf(JSON.parse(kept));
  const held = await keptHash(place);
  if (held?.hash !== hash) gone();
  return { ...place, size: held.size, modifiedAt: held.modifiedAt };
}

async function stillHeld(file) {
  if (!unchanged(file, await host.files.stat(placeOf(file)))) gone();
}

async function serveOpen({ hash, start, end }, relation) {
  const file = await heldFile(hash, relation);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || start >= file.size) {
    host.fail("unsupported", "Rango no válido");
  }
  const to = Math.min(end, file.size, start + CHUNK);
  const read = await host.files.read({ ...placeOf(file), offset: start, length: to - start });
  await stillHeld(file);
  return { start, totalSize: file.size, data: read.toBase64() };
}

async function serveStatus({ hash }, relation) {
  await stillHeld(await heldFile(hash, relation));
  return { phase: "ready" };
}

async function serve({ from, payload }) {
  const { self, devices } = await host.peer.devices();
  const account = devices.find((device) => device.key === from)?.account;
  const relation = account === "own" || account === "peda" ? account : "friend";
  switch (payload?.op) {
    case "offers":
      return serveOffers(payload.song, self, relation);
    case "open":
      return serveOpen(payload, relation);
    case "status":
      return serveStatus(payload, relation);
    default:
      return host.fail("unsupported", "Operación desconocida");
  }
}

async function offers(args) {
  if (typeof args?.title !== "string" || args.title.trim() === "") host.fail("unsupported", "Falta el título");
  const { devices, absent = 0 } = await host.peer.devices();
  const song = { title: args.title, artists: args.artists ?? [], album: args.album ?? null, durationMs: args.durationMs ?? null, isrc: args.isrc ?? null };
  const wait = Number.isSafeInteger(args.timeoutMs) && args.timeoutMs > 0 ? { timeoutMs: Math.ceil(args.timeoutMs * DEVICE_SHARE) } : {};
  const answers = await Promise.all(
    devices.map((device) =>
      host.peer.request({ device: device.key, payload: { op: "offers", song }, ...wait }).then(
        (answer) => ({ device, answer }),
        (error) => ({ device, answer: null, silent: error.code === "unavailable" }),
      ),
    ),
  );
  const result = [];
  for (const entry of answers) {
    if (!Array.isArray(entry.answer?.offers)) continue;
    for (const offer of entry.answer.offers) {
      if (typeof offer.hash !== "string" || !Number.isSafeInteger(offer.size) || offer.size <= 0) continue;
      result.push({
        id: `${entry.device.key}:${offer.hash}`,
        container: offer.container ?? null,
        codec: offer.codec ?? null,
        bitrate: null,
        variableBitrate: null,
        sampleRate: null,
        bitDepth: null,
        channels: null,
        size: offer.size,
        durationMs: null,
        release: null,
        fileName: offer.fileName ?? null,
        hash: offer.hash,
        provider: entry.device.key,
        metered: offer.metered === true,
        server: offer.server === true,
        own: entry.device.account === "own",
      });
    }
  }
  const silent = answers.filter((entry) => entry.silent).length;
  return { offers: result, answered: answers.length - silent, silent: silent + absent };
}

function parts(offerId) {
  const [device, hash, ...rest] = String(offerId ?? "").split(":");
  if (!device || !hash || rest.length > 0) host.fail("notFound", "Oferta desconocida");
  return { device, hash };
}

async function open(args) {
  const { device, hash } = parts(args?.offerId);
  if (!Number.isSafeInteger(args.start) || !Number.isSafeInteger(args.end) || args.start < 0 || args.end <= args.start) {
    host.fail("unsupported", "Rango no válido");
  }
  const pieces = [];
  let totalSize = 0;
  let at = args.start;
  while (at < args.end) {
    const answer = await host.peer.request({ device, payload: { op: "open", hash, start: at, end: args.end } });
    if (typeof answer?.data !== "string" || !Number.isSafeInteger(answer.totalSize)) host.fail("badResponse", "Rango mal formado");
    const bytes = Uint8Array.fromBase64(answer.data);
    totalSize = answer.totalSize;
    pieces.push(bytes);
    at += bytes.length;
    if (bytes.length === 0 || at >= totalSize) break;
  }
  const joined = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    joined.set(piece, offset);
    offset += piece.length;
  }
  return { start: args.start, totalSize, data: joined.toBase64() };
}

async function status(args) {
  const { device, hash } = parts(args?.offerId);
  const answer = await host.peer.request({ device, payload: { op: "status", hash } });
  return { phase: answer?.phase ?? "ready", provider: { name: null }, progress: null, queuePosition: null, waitSeconds: null };
}

async function cancel(args) {
  parts(args?.offerId);
  return null;
}

export default { offers, open, status, cancel, serve };
