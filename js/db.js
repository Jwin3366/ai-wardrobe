/**
 * IndexedDB Local-First Storage for 衣间 AI Wardrobe
 * Stores high-res garment photos, flat-lays, outfits, inspirations,
 * profile + model card images, styling rules, gap list, chat history, and settings.
 */

const DB_NAME = 'yijian_wardrobe_db';
const DB_VERSION = 1;

const STORES = {
  garments: { keyPath: 'id' },
  outfits: { keyPath: 'id' },
  inspirations: { keyPath: 'id' },
  rules: { keyPath: 'id' },
  gaps: { keyPath: 'id' },
  messages: { keyPath: 'id' },
  kv: { keyPath: 'key' },
};

let dbPromise = null;

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      for (const [name, opts] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, opts);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function runTx(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          result = fn(store);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export async function listAll(storeName) {
  const items = await runTx(storeName, 'readonly', (s) => s.getAll());
  return (items || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function getItem(storeName, key) {
  return runTx(storeName, 'readonly', (s) => s.get(key));
}

export async function putItem(storeName, value) {
  return runTx(storeName, 'readwrite', (s) => s.put(value));
}

export async function deleteItem(storeName, key) {
  return runTx(storeName, 'readwrite', (s) => s.delete(key));
}

export async function clearStore(storeName) {
  return runTx(storeName, 'readwrite', (s) => s.clear());
}

export async function getKV(key, fallback = null) {
  const row = await getItem('kv', key);
  return row ? row.value : fallback;
}

export async function setKV(key, value) {
  return putItem('kv', { key, value, updatedAt: Date.now() });
}

// Default data seeds
export const DEFAULT_PROFILE = {
  nickname: '你',
  city: 'Kuala Lumpur',
  heightCm: 160,
  weightKg: 52,
  bustCm: 84,
  waistCm: 65,
  hipsCm: 90,
  shoulderCm: 38,
  shoeSize: '37 (EU)',
  notes: '马来西亚热带气候，户外闷热/雨季湿润，室内冷气偏冷。',
  modelCard: {
    front: null, // data URL
    side: null,
    back: null,
    face: null,
  },
  customBackground: null, // data URL; null => ./assets/default-bg.png
  updatedAt: Date.now(),
};

export const DEFAULT_RULES = [
  {
    id: 'rule_direct_outfit',
    text: '问「今天X度穿什么」时，直接从衣柜挑好一整套，不要让我自己选。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 1,
  },
  {
    id: 'rule_rotate_inner',
    text: '内搭轮换着用，不要每套都用同一件白打底（优先选穿得少、最久没穿的）。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 2,
  },
  {
    id: 'rule_black_outer_accent',
    text: '黑外套里面不要叠两层灰，要留一处亮色点缀。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 3,
  },
  {
    id: 'rule_match_flatlay',
    text: '每件衣服的颜色和版型严格对照它的平铺图，不要凭印象画。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 4,
  },
  {
    id: 'rule_gap_honesty',
    text: '缺的配饰（帽子/围巾/鞋/包）可以直接配进效果图里，但必须明确告诉我缺什么并记进缺口清单，绝不把我没有的衣服说成我有的。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 5,
  },
  {
    id: 'rule_learn_corrections',
    text: '我纠正你的每一次，都提炼成一条新规则记住，以后自动遵守。',
    source: '内置',
    locked: true,
    enabled: true,
    createdAt: 6,
  },
];

export const DEFAULT_SETTINGS = {
  chatProvider: 'gemini', // 'gemini' | 'claude' | 'openai'
  geminiKey: '',
  geminiTextModel: 'gemini-3.8-flash',
  geminiImageModel: 'gemini-nano-banana-3',
  claudeKey: '',
  claudeModel: 'claude-sonnet-4-5',
  openaiKey: '',
  openaiModel: 'gpt-4o-mini',
  autoFlatlayAI: true,
  autoAnalyzeInspiration: true,
};

export async function ensureSeeded() {
  const seeded = await getKV('seeded_v1', false);
  if (!seeded) {
    await setKV('profile', DEFAULT_PROFILE);
    await setKV('settings', DEFAULT_SETTINGS);
    for (const r of DEFAULT_RULES) {
      await putItem('rules', r);
    }
    await putItem('messages', {
      id: uid('msg'),
      role: 'assistant',
      text: '哼，总算把你的「衣间」开起来了。\n\n先说好啊，我可不是那种只会附和你的普通助手——衣服乱买我会吐槽，但吉隆坡突然下暴雨我也一定会先盯着你带外套和伞。\n\n你可以先去下方「衣柜」连拍上传当季二三十件常穿的，或者直接在这里告诉我：\n• 你的身材数据（比如：身高160 体重52 胸围84 腰围65 臀围90 肩宽38 鞋码37）\n• 「今天28度下雨去上班穿什么」\n• 发商店想买的衣服照片 + 价格（RM），我帮你看有没有重复、好不好搭、划不划算\n\n顺便一提，去右上角⚙️填上你的 Gemini API Key，我就能直接帮你生成**纯白底电商平铺图**和**本人模特上身图**啦～',
      createdAt: Date.now(),
    });
    await setKV('seeded_v1', true);
  }
}

export async function exportBackup() {
  const payload = {
    app: '衣间 AI Wardrobe',
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: await getKV('profile', DEFAULT_PROFILE),
    garments: await listAll('garments'),
    outfits: await listAll('outfits'),
    inspirations: await listAll('inspirations'),
    rules: await listAll('rules'),
    gaps: await listAll('gaps'),
    messages: await listAll('messages'),
    // Note: API keys intentionally excluded for safety when sharing backups
  };
  return JSON.stringify(payload);
}

export async function importBackup(jsonText) {
  const data = JSON.parse(jsonText);
  if (!data || !Array.isArray(data.garments)) {
    throw new Error('备份文件格式不对哦，不是「衣间」的导出文件。');
  }
  if (data.profile) await setKV('profile', { ...DEFAULT_PROFILE, ...data.profile });
  for (const storeName of ['garments', 'outfits', 'inspirations', 'rules', 'gaps', 'messages']) {
    if (Array.isArray(data[storeName])) {
      await clearStore(storeName);
      for (const item of data[storeName]) {
        await putItem(storeName, item);
      }
    }
  }
}
