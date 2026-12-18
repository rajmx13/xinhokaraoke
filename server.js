// Plataforma de Karaokê — servidor enxuto, sem dependências (Node >= 18).
// Busca vídeos reais de karaokê no YouTube, confere via oEmbed se cada vídeo
// permite tocar incorporado e serve a página. O vídeo toca no player oficial
// do YouTube dentro do site; nenhum vídeo é baixado ou retransmitido.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const RECOMMENDED_CHANNELS = [
  'ponto do karaoke',
  'muramatsu',
  'karaoke show oficial',
  'viguiba',
  'musicas de karaoke brasil',
  'power mix karaoke oficial',
  'karaoke no tom',
  'sing king',
  'karafun',
  'stingray karaoke',
  'party tyme karaoke',
];

const KARAOKE_TERMS = ['karaoke', 'playback', 'videoke', 'videoque', 'instrumental', 'sing king', 'karafun'];

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isRecommended(channel) {
  const c = normalize(channel);
  return RECOMMENDED_CHANNELS.some((name) => c === name || c.startsWith(name));
}

function isKaraokeVideo(title, channel) {
  const haystack = normalize(`${title} ${channel}`);
  return KARAOKE_TERMS.some((term) => haystack.includes(term));
}

function parseDurationSeconds(text) {
  if (!text) return null;
  const parts = String(text).split(':').map((p) => parseInt(p, 10));
  if (parts.some((p) => Number.isNaN(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function parseViews(text) {
  if (!text) return null;
  const digits = String(text).replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : null;
}

function formatViews(views) {
  if (views == null) return null;
  if (views >= 1e6) return `${(views / 1e6).toFixed(1).replace('.', ',')} mi de visualizações`;
  if (views >= 1e3) return `${(views / 1e3).toFixed(1).replace('.', ',')} mil visualizações`;
  return `${views} visualizações`;
}

// Extrai o objeto JSON de `var ytInitialData = {...};` respeitando strings.
function extractInitialData(html) {
  const marker = 'var ytInitialData = ';
  const start = html.indexOf(marker);
  if (start === -1) return null;
  let i = start + marker.length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start + marker.length, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function collectVideoRenderers(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoRenderers(item, out);
    return;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) out.push(node.videoRenderer);
  for (const value of Object.values(node)) collectVideoRenderers(value, out);
}

function runsText(runs) {
  if (!runs || !Array.isArray(runs.runs)) return '';
  return runs.runs.map((r) => r.text || '').join('');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const YT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'pt-BR,pt;q=0.9',
};

async function searchYouTube(query) {
  const url =
    'https://www.youtube.com/results?search_query=' +
    encodeURIComponent(query) +
    '&hl=pt-BR&gl=BR';
  const res = await fetchWithTimeout(url, { headers: YT_HEADERS });
  if (!res.ok) throw new Error(`YouTube respondeu ${res.status}`);
  const html = await res.text();
  const data = extractInitialData(html);
  if (!data) throw new Error('Não foi possível ler os resultados do YouTube');
  const renderers = [];
  collectVideoRenderers(data, renderers);
  const seen = new Set();
  const videos = [];
  for (const v of renderers) {
    if (seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const title = runsText(v.title);
    const channel = runsText(v.ownerText) || runsText(v.longBylineText);
    const duration = v.lengthText ? v.lengthText.simpleText : null;
    const durationSeconds = parseDurationSeconds(duration);
    if (!title || !isKaraokeVideo(title, channel)) continue;
    if (durationSeconds != null && (durationSeconds < 60 || durationSeconds > 15 * 60)) continue;
    if (!/^[A-Za-z0-9_-]{11}$/.test(v.videoId)) continue;
    const thumbs = ((v.thumbnail && v.thumbnail.thumbnails) || []).filter((t) =>
      /^https:\/\/i\.ytimg\.com\//.test(t.url || '')
    );
    const views = parseViews(v.viewCountText ? v.viewCountText.simpleText : null);
    videos.push({
      id: v.videoId,
      title,
      channel,
      duration,
      views,
      viewsText: formatViews(views),
      thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : null,
      recommended: isRecommended(channel),
      embeddable: null,
    });
  }
  return videos;
}

// oEmbed: 200 = o dono permite tocar incorporado; 401/403/404 = não permite.
// Qualquer outro resultado fica como "desconhecido" (null), sem bloquear.
const embedCache = new Map();
async function checkEmbeddable(id) {
  if (embedCache.has(id)) return embedCache.get(id);
  let result = null;
  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${id}`
      )}&format=json`,
      { headers: YT_HEADERS },
      6000
    );
    if (res.ok) result = true;
    else if ([401, 403, 404].includes(res.status)) result = false;
  } catch {
    result = null;
  }
  if (embedCache.size > 500) embedCache.clear();
  embedCache.set(id, result);
  return result;
}

async function searchKaraoke(rawQuery) {
  const q = rawQuery.trim();
  const normalized = normalize(q);
  const expanded = KARAOKE_TERMS.some((t) => normalized.includes(t))
    ? q
    : `${q} karaokê playback com letra`;
  let videos = await searchYouTube(expanded);
  if (videos.length === 0) videos = await searchYouTube(`${q} karaoke`);
  const candidates = videos.slice(0, 24);
  await Promise.all(
    candidates.map(async (video) => {
      video.embeddable = await checkEmbeddable(video.id);
    })
  );
  const rank = (v) => (v.embeddable === true ? 0 : v.embeddable === null ? 1 : 2);
  return candidates
    .map((video, index) => ({ video, index }))
    .sort((a, b) => {
      if (rank(a.video) !== rank(b.video)) return rank(a.video) - rank(b.video);
      if (a.video.recommended !== b.video.recommended) return a.video.recommended ? -1 : 1;
      return a.index - b.index;
    })
    .slice(0, 15)
    .map(({ video }) => video);
}

// Cache curto da busca + limite simples por IP, para não abusar do YouTube.
const searchCache = new Map();
let buscasEmAndamento = 0;
const rateBuckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter((t) => now - t < 60000);
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  if (rateBuckets.size > 1000) rateBuckets.clear();
  return bucket.length > 30;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function securityHeaders() {
  return {
    // frame-src libera só o player oficial do YouTube; o resto fica fechado.
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://i.ytimg.com data:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
    // Essencial: envia a origem do site ao player do YouTube. Sem Referer,
    // o YouTube recusa o vídeo incorporado (Erro 153, tela preta/branca).
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
}

function sendJson(res, status, body) {
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}


// Contador de visitas do rodapé: uma vez por visita, robô não conta,
// nenhum dado pessoal guardado. O total fica em /data (volume da Railway,
// permanente) quando existe; sem volume, fica em .data e zera ao republicar.
const VIEWS_DIR = fs.existsSync('/data') ? '/data' : path.join(__dirname, '.data');
const VIEWS_FILE = path.join(VIEWS_DIR, 'views.json');
let totalVisitas = 0;
try {
  totalVisitas = JSON.parse(fs.readFileSync(VIEWS_FILE, 'utf8')).total || 0;
} catch { /* primeira vez */ }
const visitasRecentes = new Map();
function registrarVisita(ip, userAgent) {
  if (/bot|crawl|spider|slurp|preview|headless/i.test(userAgent || '')) return totalVisitas;
  const agora = Date.now();
  if (agora - (visitasRecentes.get(ip) || 0) < 30 * 60 * 1000) return totalVisitas;
  visitasRecentes.set(ip, agora);
  if (visitasRecentes.size > 1000) visitasRecentes.clear();
  totalVisitas++;
  try {
    fs.mkdirSync(VIEWS_DIR, { recursive: true });
    fs.writeFileSync(VIEWS_FILE, JSON.stringify({ total: totalVisitas }));
  } catch (err) {
    console.error('Não consegui guardar o contador:', err.message);
  }
  return totalVisitas;
}

const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...securityHeaders(), Allow: 'GET, HEAD' });
    return res.end('Método não permitido');
  }
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return sendJson(res, 400, { error: 'Pedido inválido.' });
  }

  if (url.pathname === '/api/views') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    return sendJson(res, 200, { total: registrarVisita(ip, req.headers['user-agent']) });
  }

  if (url.pathname === '/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (url.pathname === '/api/search') {
    const q = (url.searchParams.get('q') || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (q.length < 2 || q.length > 120) {
      return sendJson(res, 400, { error: 'Digite o nome da música ou do cantor.' });
    }
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    if (rateLimited(String(ip).split(',')[0].trim())) {
      return sendJson(res, 429, { error: 'Muitas pesquisas seguidas. Espere um minuto e tente de novo.' });
    }
    const cacheKey = normalize(q);
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      return sendJson(res, 200, { query: q, results: cached.results, cached: true });
    }
    if (buscasEmAndamento >= 4) {
      return sendJson(res, 429, { error: 'Muita gente pesquisando agora. Tente de novo em instantes.' });
    }
    buscasEmAndamento++;
    try {
      const results = await searchKaraoke(q);
      if (searchCache.size > 100) searchCache.clear();
      searchCache.set(cacheKey, { at: Date.now(), results });
      return sendJson(res, 200, { query: q, results });
    } catch (err) {
      console.error('Erro na busca:', err.message);
      return sendJson(res, 502, {
        error: 'Não consegui buscar agora. Confira a internet e tente de novo.',
      });
    } finally {
      buscasEmAndamento--;
    }
  }

  // Arquivos estáticos (somente dentro de public/).
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, securityHeaders());
    return res.end('Pedido inválido');
  }
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, securityHeaders());
    return res.end('Proibido');
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { ...securityHeaders(), 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Página não encontrada');
    }
    res.writeHead(200, {
      ...securityHeaders(),
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=300',
    });
    res.end(content);
  });
});

server.headersTimeout = 10000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;

// 0.0.0.0 + PORT: lição do portal — não depender de HOSTNAME.
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Plataforma de Karaokê no ar na porta ${PORT}`);
});
