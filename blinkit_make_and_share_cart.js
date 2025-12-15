// blinkit_make_and_share_cart_fixed.js
// npm install axios readline-sync
// DEBUG=1 to print raw search response
// Example run:
// ACCESS_TOKEN="v2::..." AUTH_KEY="..." COOKIE="gr_1_accessToken=..." HTTP_PROXY="http://localhost:9495" node blinkit_make_and_share_cart_fixed.js

const axios = require('axios');
const readline = require('readline-sync');

const DEBUG = Boolean(process.env.DEBUG && process.env.DEBUG !== '0');

const BASE = process.env.BASE || 'https://blinkit.com';
const SEARCH_PATH = '/v1/layout/search';
const SHARE_PATH = '/v1/assist/cart/share';

// ---- Hardcoded shopping list ----
const SHOPPING_LIST = [
  { name: 'Milk', quantity: 2 },
  { name: 'Eggs', quantity: 1 },
  { name: 'Atta', quantity: 1 },
  { name: 'Onion', quantity: 1 },
  { name: 'Tomato', quantity: 1 },
];

// ---- Auth & optional headers from env ----
async function getAuthInfo() {
  const auth = {
    access_token: process.env.ACCESS_TOKEN || null,
    auth_key: process.env.AUTH_KEY || null,
    cookie: process.env.COOKIE || null,
    device_id: process.env.DEVICE_ID || 'db73b9a79bdbbf87',
    session_uuid: process.env.SESSION_UUID || 'a1ff0ab0-c263-4c22-aef5-d00423c7229b',
    device_token: process.env.DEVICE_TOKEN || null,
    req_key: process.env.REQ_KEY || null,
    advertising_id: process.env.ADVERTISING_ID || null,
    lat: process.env.LAT || '21.1799849',
    lon: process.env.LON || '79.0868605',
    rn_bundle_version: process.env.RN_BUNDLE_VERSION || '1009003012',
    app_version: process.env.APP_VERSION || '1010101010',
    host_app: process.env.HOST_APP || 'blinkit',
  };

  if (!auth.access_token && !auth.cookie && !auth.auth_key) {
    console.log('No ACCESS_TOKEN / COOKIE / AUTH_KEY provided in env.');
    const c = readline.question('Paste COOKIE (or Enter to skip): ');
    if (c) auth.cookie = c.trim();
    if (!auth.cookie) {
      const at = readline.question('Paste ACCESS_TOKEN (or Enter to skip): ');
      if (at) auth.access_token = at.trim();
    }
    if (!auth.cookie && !auth.access_token) {
      const ak = readline.question('Paste AUTH_KEY (or Enter to skip): ');
      if (ak) auth.auth_key = ak.trim();
    }
  }

  return auth;
}

function buildHeaders(auth) {
  const h = {
    Referer: 'https://blinkit.com/s/?q=',
    'User-Agent': process.env.USER_AGENT || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    Origin: 'https://blinkit.com',
    Accept: '*/*',
    'Content-Type': 'application/json',
    'Accept-Language': process.env.ACCEPT_LANGUAGE || 'en-US,en;q=0.9',
    rn_bundle_version: auth.rn_bundle_version,
    app_version: auth.app_version,
    device_id: auth.device_id,
    app_client: 'consumer_web',
    lat: auth.lat,
    lon: auth.lon,
    web_app_version: process.env.WEB_APP_VERSION || '1008010016',
    session_uuid: auth.session_uuid,
    host_app: auth.host_app
  };

  if (auth.cookie) h['Cookie'] = auth.cookie;
  if (auth.access_token) h['access_token'] = auth.access_token;
  if (auth.auth_key) h['auth_key'] = auth.auth_key;
  if (auth.device_token) h['device_token'] = auth.device_token;
  if (auth.req_key) h['req_key'] = auth.req_key;
  if (auth.advertising_id) h['advertising_id'] = auth.advertising_id;

  // Allow user to pass extra headers via env var (JSON string)
  if (process.env.EXTRA_HEADERS) {
    try {
      const extra = JSON.parse(process.env.EXTRA_HEADERS);
      Object.assign(h, extra);
    } catch (e) {
      console.warn('Could not parse EXTRA_HEADERS env var (must be JSON). Skipping.');
    }
  }

  return h;
}

// ---- Search (exact POST shape you provided) ----
async function searchQuery(query, headers) {
  const url = `${BASE}${SEARCH_PATH}?q=${encodeURIComponent(query)}&search_type=type_to_search`;
  try {
    const resp = await axios.post(url, {}, { headers, timeout: 10000 });
    if (DEBUG) {
      console.log('--- RAW SEARCH RESPONSE for:', query, '---');
      console.log(JSON.stringify(resp.data, null, 2));
    }
    return resp.data;
  } catch (err) {
    console.error('Search error for', query, ':', err.response ? (err.response.status + ' ' + JSON.stringify(err.response.data)) : err.message);
    return null;
  }
}

// ---- Strong recursive extractor + normalization (handles nested name/image objects) ----
function extractProductFromSearch(resp) {
  if (!resp || typeof resp !== 'object') return null;

  const candidates = [];

  function looksLikeProduct(o) {
    if (!o || typeof o !== 'object') return false;
    const keys = Object.keys(o).map(k => k.toLowerCase());
    const hasId = keys.some(k => /\b(id|pid|productid|product_id|_id|sku|p_id)\b/.test(k));
    const hasName = keys.some(k => /\b(name|title|product_name|display_name|label|text)\b/.test(k));
    return hasId && hasName;
  }

  function normalize(o) {
    if (!o || typeof o !== 'object') return null;

    // product_id
    const rawId = o.product_id || o.id || o.pid || o.productId || o._id || o.sku || o.p_id;
    const product_id = rawId != null ? String(rawId) : null;

    // name can be either string or object { text: "...", ... }
    let name = o.name || o.product_name || o.title || o.display_name || o.label || null;
    if (typeof name === 'object' && name !== null) {
      if (typeof name.text === 'string') name = name.text;
      else {
        // try to find first string prop
        const textKey = Object.keys(name).find(k => typeof name[k] === 'string');
        name = textKey ? name[textKey] : JSON.stringify(name);
      }
    }
    if (typeof name !== 'string') name = name ? String(name) : 'Unknown';

    // image_url: could be string or { url: "..." } or { image: { url: ... } } or images[]
    let image_url = '';
    if (o.image_url && typeof o.image_url === 'string') image_url = o.image_url;
    else if (o.image_url && typeof o.image_url === 'object' && o.image_url.url) image_url = o.image_url.url;
    else if (o.image && typeof o.image === 'string') image_url = o.image;
    else if (o.image && typeof o.image === 'object' && o.image.url) image_url = o.image.url;
    else if (o.images && Array.isArray(o.images) && o.images.length) {
      image_url = typeof o.images[0] === 'string' ? o.images[0] : (o.images[0].url || '');
    } else if (o.picture && typeof o.picture === 'string') image_url = o.picture;
    else if (o.media && Array.isArray(o.media) && o.media.length) image_url = (o.media[0].url || o.media[0].image || '');

    image_url = image_url || '';

    // price / mrp (try to coerce to integer rupees)
    let mrp = 0;
    if (o.mrp != null) mrp = Number(o.mrp) || 0;
    else if (o.price != null) mrp = Number(o.price) || 0;
    else if (o.selling_price != null) mrp = Number(o.selling_price) || 0;
    // If we only have price object
    else if (o.price_object && typeof o.price_object === 'object' && (o.price_object.amount || o.price_object.value)) {
      mrp = Number(o.price_object.amount || o.price_object.value) || 0;
    }

    // Ensure primitive types and sane defaults
    return {
      product_id,
      name,
      mrp: Number(isNaN(mrp) ? 0 : Math.round(mrp)),
      image_url
    };
  }

  function walk(node) {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const el of node) walk(el);
      return;
    }
    if (typeof node !== 'object') return;

    if (looksLikeProduct(node)) {
      const n = normalize(node);
      if (n && n.product_id) candidates.push(n);
    }

    // Special-case likely Blinkit layout keys to prioritize
    const priorityKeys = ['card', 'payload', 'product', 'products', 'items', 'tiles', 'cards', 'variants', 'data', 'product_info', 'tile', 'module', 'modules', 'results', 'hits', 'search_results', 'layout'];
    for (const k of Object.keys(node)) {
      if (priorityKeys.includes(k.toLowerCase())) {
        walk(node[k]);
      }
    }
    // Then full recursion
    for (const v of Object.values(node)) walk(v);
  }

  try {
    walk(resp);
  } catch (e) {
    if (DEBUG) console.warn('Extractor walk error:', e && e.message);
  }

  if (candidates.length === 0) return null;

  // Deduplicate and score (prefer non-zero mrp and earlier appearance)
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    const id = c.product_id || JSON.stringify(c);
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(c);
    }
  }

  unique.sort((a, b) => {
    const aScore = (a.mrp > 0 ? 2 : 0);
    const bScore = (b.mrp > 0 ? 2 : 0);
    return bScore - aScore; // prefer higher score
  });

  return unique[0];
}

// ---- Build cart items: convert everything to primitive types the share API expects ----
function buildCartItems(foundMap, shoppingList) {
  const items = [];
  for (const li of shoppingList) {
    const found = foundMap[li.name];
    if (!found || !found.product_id) {
      console.log('Skipping (no product):', li.name);
      continue;
    }

    // Ensure primitive fields
    const image_url = (found.image_url && typeof found.image_url === 'string') ? found.image_url : String(found.image_url || '');
    const name = (found.name && typeof found.name === 'string') ? found.name : String(found.name || li.name);
    let mrp = Number(found.mrp || 0);
    // If mrp is 0, set a small fallback (some servers choke on 0 price). Use 0 if you prefer.
    if (mrp === 0 && process.env.FORCE_NONZERO_MRP === '1') mrp = 1;

    items.push({
      image_url,
      quantity: li.quantity || 1,
      mrp,
      name,
      product_id: String(found.product_id)
    });
  }
  return items;
}

// ---- Share with retry/backoff ----
function getShareHost() {
  if (process.env.SHARE_HOST && process.env.SHARE_HOST.trim()) return process.env.SHARE_HOST.trim();
  return 'https://api2.grofers.com';
}

async function shareCartWithRetry(payload, headers, maxRetries = 3) {
  const host = getShareHost();
  const url = `${host}${SHARE_PATH}`;
  let attempt = 0;
  let lastErr = null;

  while (attempt < maxRetries) {
    attempt++;
    try {
      if (attempt > 1) {
        const backoff = 500 * Math.pow(2, attempt - 2);
        console.log(`Retry #${attempt} after ${backoff}ms...`);
        await new Promise(r => setTimeout(r, backoff));
      } else {
        console.log('Sharing to:', url);
      }

      const resp = await axios.post(url, payload, { headers, timeout: 15000 });
      return resp.data;
    } catch (err) {
      lastErr = err;
      const status = err.response && err.response.status;
      const body = err.response && err.response.data;
      console.error(`Share attempt #${attempt} failed:`, status || err.message);
      if (body) {
        console.error('Upstream body:', JSON.stringify(body, null, 2));
      }
      // Retry only on 5xx or network errors
      if (status && status >= 500 && status < 600) {
        continue;
      } else if (!status) {
        // network error
        continue;
      } else {
        // client error (4xx) - don't retry
        break;
      }
    }
  }

  throw lastErr || new Error('Share failed after retries');
}

// ---- Main flow ----
(async function main() {
  const auth = await getAuthInfo();
  const headers = buildHeaders(auth);

  const foundMap = {};

  for (const item of SHOPPING_LIST) {
    console.log('Searching ->', item.name);
    const raw = await searchQuery(item.name, headers);
    const prod = extractProductFromSearch(raw);
    if (prod) {
      console.log(`  Found: ${prod.name} | id=${prod.product_id} | mrp=${prod.mrp} | img=${prod.image_url ? prod.image_url.slice(0,80) : ''}`);
      foundMap[item.name] = prod;
    } else {
      console.warn('  No product found for', item.name, '- turn on DEBUG=1 to inspect raw response.');
    }
  }

  const items = buildCartItems(foundMap, SHOPPING_LIST);
  if (items.length === 0) {
    console.error('No cart items built. Exiting.');
    process.exit(1);
  }

  const payload = {
    show_share_cart_preview: false,
    items,
    total_items: items.length,
    cart_value: items.reduce((s, it) => s + (Number(it.mrp || 0) * Number(it.quantity || 1)), 0),
    shouldIgnoreCaching: false
  };

  // Print a compact summary for verification
  console.log('Payload summary:', JSON.stringify({
    total_items: payload.total_items,
    cart_value: payload.cart_value,
    items: payload.items.map(i => ({ name: i.name, product_id: i.product_id, qty: i.quantity, mrp: i.mrp }))
  }, null, 2));

  try {
    const result = await shareCartWithRetry(payload, headers, 3);
    console.log('Share response:', JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('Final share failure:', err.response ? (err.response.status + ' ' + JSON.stringify(err.response.data)) : err.message);
    process.exit(1);
  }
})();
