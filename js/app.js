/**
 * 衣间 · AI 私人衣橱 — Main Reactive App Controller
 */

import {
  uid,
  ensureSeeded,
  listAll,
  putItem,
  deleteItem,
  getKV,
  setKV,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  exportBackup,
  importBackup,
} from './db.js';
import {
  MALAYSIA_CITIES,
  OCCASIONS,
  FESTIVALS,
  fetchMalaysiaWeather,
  detectUpcomingFestival,
} from './weather.js';
import {
  fileToDataURL,
  compressImage,
  buildLocalFlatlay,
  generateLookbookLinenCover,
} from './canvas.js';
import {
  buildSystemPrompt,
  extractActionJson,
  parseProfileUpdateFromText,
  parseRuleFromText,
  parseOutfitRequest,
  localPickOutfit,
  formatLocalOutfitReply,
} from './persona.js';
import {
  hasChatKey,
  hasImageGenKey,
  callChatAI,
  autoClassifyGarment,
  generateEcommerceFlatlay,
  generateTryOnPhoto,
  analyzeInspirationScreenshot,
  runBuyCheck,
} from './ai.js';

// Global reactive state
const state = {
  profile: { ...DEFAULT_PROFILE },
  settings: { ...DEFAULT_SETTINGS },
  garments: [],
  outfits: [],
  inspirations: [],
  rules: [],
  gaps: [],
  messages: [],
  weather: null,
  activeCat: '全部',
  // Batch queue
  batchQueue: [], // { id, rawUrl, category, name, color, style, thickness, status }
  camStream: null,
  // Modals
  editingGarmentId: null,
  viewingOrig: false,
  chatAttachUrl: null,
  bcImgUrl: null,
  deferredInstallPrompt: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let toastTimer = null;
function toast(msg, ms = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

// ---------- Initialization ----------
async function init() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    $('#btn-install-pwa').classList.remove('hidden');
  });

  await ensureSeeded();
  await reloadAllData();
  populateSelects();
  bindEvents();
  renderAll();
  await refreshWeather();
}

async function reloadAllData() {
  state.profile = { ...DEFAULT_PROFILE, ...(await getKV('profile', DEFAULT_PROFILE)) };
  state.settings = { ...DEFAULT_SETTINGS, ...(await getKV('settings', DEFAULT_SETTINGS)) };
  state.garments = await listAll('garments');
  state.outfits = await listAll('outfits');
  state.inspirations = await listAll('inspirations');
  state.rules = await listAll('rules');
  state.gaps = await listAll('gaps');
  state.messages = (await listAll('messages')).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function populateSelects() {
  $('#pf-city').innerHTML = MALAYSIA_CITIES.map(
    (c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.label)}</option>`
  ).join('');
  $('#lb-occasion').innerHTML = OCCASIONS.map(
    (o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`
  ).join('');
  const autoFest = detectUpcomingFestival();
  $('#lb-festival').innerHTML = FESTIVALS.map(
    (f) => `<option value="${escapeHtml(f)}" ${f === autoFest ? 'selected' : ''}>${escapeHtml(f)}</option>`
  ).join('');
}

async function refreshWeather() {
  const w = await fetchMalaysiaWeather(state.profile.city);
  state.weather = w;
  $('#header-weather').textContent = `${w.cityLabel} · ${w.temp}°C · ${w.season}`;
  $('#w-icon').textContent = w.icon;
  $('#w-temp').textContent = `${w.temp}°C`;
  $('#w-season-badge').textContent = w.season;
  $('#w-season-badge').className = `badge ${w.isRainy ? 'badge-sage' : 'badge-accent'}`;
  $('#w-desc').textContent = `${w.condition} · 湿度 ${w.humidity}% · 降雨 ${w.rainProb}%`;
  $('#lb-temp').value = w.temp;
}

// ---------- Navigation ----------
function switchTab(name) {
  $$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  if (name === 'chat') scrollChatBottom();
}

// ---------- Render All ----------
function renderAll() {
  renderWardrobe();
  renderLookbook();
  renderChat();
  renderInspirations();
  renderProfile();
  renderGaps();
  renderRules();
}

function renderWardrobe() {
  const counts = { 全部: state.garments.length, 上衣: 0, 下装: 0, 外套: 0, 鞋子: 0, 配饰: 0 };
  for (const g of state.garments) {
    if (counts[g.category] !== undefined) counts[g.category]++;
  }
  $$('#cat-chips .chip').forEach((ch) => {
    const cat = ch.dataset.cat;
    ch.classList.toggle('active', cat === state.activeCat);
    ch.querySelector('.chip-cnt').textContent = counts[cat] ?? 0;
  });

  const unboughtGaps = state.gaps.filter((g) => !g.bought).length;
  $('#wardrobe-gap-banner').classList.toggle('hidden', unboughtGaps === 0);
  $('#gap-count-inline').textContent = unboughtGaps;

  const list =
    state.activeCat === '全部'
      ? state.garments
      : state.garments.filter((g) => g.category === state.activeCat);

  const grid = $('#wardrobe-grid');
  $('#wardrobe-empty').classList.toggle('hidden', state.garments.length > 0);
  if (list.length === 0) {
    grid.innerHTML = '';
    return;
  }

  grid.innerHTML = list
    .map(
      (g) => `
      <div class="garment-card" data-id="${g.id}">
        <div class="garment-thumb-wrap">
          <img src="${g.flatlayUrl || g.originalUrl}" alt="${escapeHtml(g.name)}" loading="lazy" />
          <span class="garment-tag">${escapeHtml(g.category)}</span>
          ${g.isAiFlatlay ? '<span class="garment-ai-dot">AI平铺</span>' : ''}
        </div>
        <div class="garment-meta">
          <div class="garment-name">${escapeHtml(g.name || '未命名单品')}</div>
          <div class="garment-sub">
            <span>${escapeHtml(g.color || '待标色')}</span>
            <span>穿 ${g.wearCount || 0} 次</span>
          </div>
        </div>
      </div>`
    )
    .join('');

  grid.querySelectorAll('.garment-card').forEach((el) => {
    el.addEventListener('click', () => openGarmentDetail(el.dataset.id));
  });
}

function renderLookbook() {
  $('#lookbook-count').textContent = `${state.outfits.length} 套`;
  $('#lookbook-empty').classList.toggle('hidden', state.outfits.length > 0);
  const wrap = $('#lookbook-list');
  if (!state.outfits.length) {
    wrap.innerHTML = '';
    return;
  }

  wrap.innerHTML = state.outfits
    .map((o) => {
      const missingHtml =
        o.missingGaps && o.missingGaps.length
          ? `<div class="lb-missing">⚠️ 缺口配饰（已记入缺口清单，非你现有）：${o.missingGaps
              .map((m) => escapeHtml(typeof m === 'string' ? m : m.item))
              .join('、')}</div>`
          : '';
      const slide2 = o.tryonUrl
        ? `<img src="${o.tryonUrl}" alt="模特上身图" />`
        : `<div class="lb-tryon-placeholder">
             <div style="font-size:32px;">🪞</div>
             <div class="strong small">第 2 张：本人模特上身图</div>
             <p class="muted xsmall">严格使用你的脸、身材比例与家居玻璃门背景<br/>只换衣服和姿势，绝不拉成高瘦通用模特</p>
             <button class="btn btn-dark btn-sm btn-gen-tryon" data-id="${o.id}">✨ 生成上身效果图</button>
           </div>`;
      return `
        <article class="lb-card" data-id="${o.id}">
          <div class="lb-swipe">
            <div class="lb-slide">
              <img src="${o.coverUrl}" alt="麻布单品展示图" />
            </div>
            <div class="lb-slide">
              ${slide2}
            </div>
          </div>
          <div class="lb-dots">
            <span class="lb-dot active"></span>
            <span class="lb-dot"></span>
          </div>
          <div class="lb-body">
            <div class="lb-header">
              <strong style="font-size:14.5px;">${escapeHtml(o.title || '今日搭配')}</strong>
              <span class="lb-temp-pill">${o.tempC ?? 28}°C ${o.rainy ? '🌧️' : '☀️'}</span>
            </div>
            <p class="muted xsmall mt-4">${escapeHtml(o.occasion || '日常')} · ${escapeHtml(o.festival || '平时')} · 左滑看上身图</p>
            ${missingHtml}
            <div class="lb-actions">
              <button class="btn btn-outline btn-xs flex-1 btn-wear-outfit" data-id="${o.id}">
                ${o.wornCount ? `✓ 已穿 ${o.wornCount} 次` : '今天穿了这套'}
              </button>
              ${o.tryonUrl ? `<button class="btn btn-outline btn-xs btn-gen-tryon" data-id="${o.id}">重画上身图</button>` : ''}
              <button class="btn btn-ghost btn-xs btn-del-outfit" data-id="${o.id}">删除</button>
            </div>
          </div>
        </article>`;
    })
    .join('');

  // Bind swipe dot indicators & actions
  wrap.querySelectorAll('.lb-card').forEach((card) => {
    const scroller = card.querySelector('.lb-swipe');
    const dots = card.querySelectorAll('.lb-dot');
    scroller.addEventListener('scroll', () => {
      const idx = Math.round(scroller.scrollLeft / scroller.clientWidth);
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
    });
  });
  wrap.querySelectorAll('.btn-gen-tryon').forEach((btn) => {
    btn.addEventListener('click', () => handleGenerateTryOn(btn.dataset.id, btn));
  });
  wrap.querySelectorAll('.btn-wear-outfit').forEach((btn) => {
    btn.addEventListener('click', () => handleMarkOutfitWorn(btn.dataset.id));
  });
  wrap.querySelectorAll('.btn-del-outfit').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('删除这套穿搭卡片吗？')) return;
      await deleteItem('outfits', btn.dataset.id);
      state.outfits = state.outfits.filter((o) => o.id !== btn.dataset.id);
      renderLookbook();
    });
  });
}

function renderChat() {
  const wrap = $('#chat-messages');
  wrap.innerHTML = state.messages
    .map((m) => {
      const cls = m.role === 'user' ? 'msg-user' : 'msg-assistant';
      const photo = m.imageUrl ? `<img src="${m.imageUrl}" class="msg-photo" alt="photo" />` : '';
      const badge = m.actionNote ? `<div class="msg-tag">${escapeHtml(m.actionNote)}</div>` : '';
      return `<div class="msg ${cls}">${photo}${escapeHtml(m.text)}${badge}</div>`;
    })
    .join('');
  scrollChatBottom();
}

function scrollChatBottom() {
  const el = $('#chat-messages');
  if (el) setTimeout(() => { el.scrollTop = el.scrollHeight; }, 30);
}

function renderInspirations() {
  $('#inspo-empty').classList.toggle('hidden', state.inspirations.length > 0);
  const grid = $('#inspo-grid');
  grid.innerHTML = state.inspirations
    .map(
      (x) => `
      <div class="inspo-card">
        <img src="${x.imageUrl}" alt="${escapeHtml(x.title || '灵感')}" loading="lazy" />
        <div class="inspo-meta">
          <div class="inspo-title">${escapeHtml(x.title || '穿搭参考')}</div>
          <div class="inspo-tags">${escapeHtml(x.tags || '待分析')}</div>
          ${x.colorPalette ? `<div class="muted xsmall mt-4">${escapeHtml(x.colorPalette)}</div>` : ''}
          <div style="text-align:right;margin-top:4px;">
            <button class="link-btn btn-del-inspo" data-id="${x.id}" style="font-size:11px;color:#999;">删除</button>
          </div>
        </div>
      </div>`
    )
    .join('');
  grid.querySelectorAll('.btn-del-inspo').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteItem('inspirations', btn.dataset.id);
      state.inspirations = state.inspirations.filter((i) => i.id !== btn.dataset.id);
      renderInspirations();
    });
  });
}

function renderProfile() {
  const p = state.profile;
  $('#pf-height').value = p.heightCm ?? 160;
  $('#pf-weight').value = p.weightKg ?? 52;
  $('#pf-bust').value = p.bustCm ?? 84;
  $('#pf-waist').value = p.waistCm ?? 65;
  $('#pf-hips').value = p.hipsCm ?? 90;
  $('#pf-shoulder').value = p.shoulderCm ?? 38;
  $('#pf-shoe').value = p.shoeSize ?? '37 (EU)';
  $('#pf-city').value = p.city ?? 'Kuala Lumpur';
  $('#pf-notes').value = p.notes ?? '';

  const mc = p.modelCard || {};
  const hasOwn = Boolean(mc.front || mc.side || mc.back || mc.face);
  const pill = $('#model-status-pill');
  pill.textContent = hasOwn
    ? '✓ 已启用你本人的模特卡（所有上身图锁定你的脸与身材比例）'
    : '当前使用：默认亚洲女生形象（上传自己照片后自动替换）';
  pill.classList.toggle('active', hasOwn);

  // Front defaults to generated default-model.jpg if empty
  $('#slot-img-front').src = mc.front || './assets/default-model.jpg';
  for (const s of ['side', 'back', 'face']) {
    const img = $(`#slot-img-${s}`);
    const ph = $(`#slot-ph-${s}`);
    if (mc[s]) {
      img.src = mc[s];
      img.classList.remove('hidden');
      ph.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      ph.classList.remove('hidden');
    }
  }

  $('#bg-preview').src = p.customBackground || './assets/default-bg.jpg';
  $('#btn-reset-bg').classList.toggle('hidden', !p.customBackground);
}

function renderGaps() {
  const wrap = $('#gap-list');
  if (!state.gaps.length) {
    wrap.innerHTML = '<p class="muted xsmall">目前没有缺口，衣柜挺齐的～</p>';
    return;
  }
  wrap.innerHTML = state.gaps
    .map(
      (g) => `
      <div class="list-row ${g.bought ? 'done' : ''}">
        <div>
          <div class="strong">${escapeHtml(g.item)}${g.estimatedRM ? ` <span class="muted xsmall">~RM${g.estimatedRM}</span>` : ''}</div>
          <div class="muted xsmall">${escapeHtml(g.reason || '')}</div>
        </div>
        <div class="list-row-actions">
          <button class="btn btn-outline btn-xs btn-toggle-gap" data-id="${g.id}">${g.bought ? '恢复' : '已买'}</button>
          <button class="btn btn-ghost btn-xs btn-del-gap" data-id="${g.id}">×</button>
        </div>
      </div>`
    )
    .join('');
  wrap.querySelectorAll('.btn-toggle-gap').forEach((b) => {
    b.addEventListener('click', async () => {
      const item = state.gaps.find((x) => x.id === b.dataset.id);
      if (!item) return;
      item.bought = !item.bought;
      await putItem('gaps', item);
      renderGaps();
      renderWardrobe();
    });
  });
  wrap.querySelectorAll('.btn-del-gap').forEach((b) => {
    b.addEventListener('click', async () => {
      await deleteItem('gaps', b.dataset.id);
      state.gaps = state.gaps.filter((x) => x.id !== b.dataset.id);
      renderGaps();
      renderWardrobe();
    });
  });
}

function renderRules() {
  const wrap = $('#rule-list');
  wrap.innerHTML = state.rules
    .slice()
    .reverse()
    .map(
      (r) => `
      <div class="list-row ${r.enabled ? '' : 'done'}">
        <div style="flex:1;">
          <div>${escapeHtml(r.text)}</div>
          <span class="badge ${r.locked ? 'badge-sage' : 'badge-accent'} mt-4">${escapeHtml(r.source || '纠正学到')}</span>
        </div>
        <div class="list-row-actions">
          <button class="btn btn-outline btn-xs btn-toggle-rule" data-id="${r.id}">${r.enabled ? '停用' : '启用'}</button>
          ${r.locked ? '' : `<button class="btn btn-ghost btn-xs btn-del-rule" data-id="${r.id}">×</button>`}
        </div>
      </div>`
    )
    .join('');
  wrap.querySelectorAll('.btn-toggle-rule').forEach((b) => {
    b.addEventListener('click', async () => {
      const r = state.rules.find((x) => x.id === b.dataset.id);
      if (!r) return;
      r.enabled = !r.enabled;
      await putItem('rules', r);
      renderRules();
    });
  });
  wrap.querySelectorAll('.btn-del-rule').forEach((b) => {
    b.addEventListener('click', async () => {
      await deleteItem('rules', b.dataset.id);
      state.rules = state.rules.filter((x) => x.id !== b.dataset.id);
      renderRules();
    });
  });
}

// ---------- Continuous Camera & Batch Upload ----------
async function openCameraModal() {
  $('#modal-camera').classList.remove('hidden');
  renderCamStrip();
  $('#cam-fallback').classList.add('hidden');

  if (!navigator.mediaDevices?.getUserMedia) {
    $('#cam-fallback').classList.remove('hidden');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
      audio: false,
    });
    state.camStream = stream;
    const video = $('#camera-video');
    video.srcObject = stream;
    await video.play();
  } catch {
    $('#cam-fallback').classList.remove('hidden');
  }
}

function stopCamera() {
  if (state.camStream) {
    state.camStream.getTracks().forEach((t) => t.stop());
    state.camStream = null;
  }
  $('#modal-camera').classList.add('hidden');
}

function snapCameraFrame() {
  const video = $('#camera-video');
  if (!video.videoWidth) {
    toast('摄像头未就绪，可点相册多选');
    return;
  }
  const flash = $('#cam-flash');
  flash.classList.add('flash');
  setTimeout(() => flash.classList.remove('flash'), 120);

  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  state.batchQueue.push({
    id: uid('q'),
    rawUrl: dataUrl,
    category: '上衣',
    name: '',
    color: '',
    style: '百搭',
    thickness: '轻薄',
    status: '待保存',
  });
  renderCamStrip();
}

function renderCamStrip() {
  $('#cam-count').textContent = `已拍 ${state.batchQueue.length} 张`;
  $('#cam-strip').innerHTML = state.batchQueue
    .map(
      (item, idx) => `
      <div class="cam-thumb-item">
        <img src="${item.rawUrl}" alt="" />
        <button class="cam-thumb-del" data-idx="${idx}">×</button>
      </div>`
    )
    .join('');
  $('#cam-strip').querySelectorAll('.cam-thumb-del').forEach((b) => {
    b.addEventListener('click', () => {
      state.batchQueue.splice(Number(b.dataset.idx), 1);
      renderCamStrip();
    });
  });
}

async function addFilesToBatchQueue(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  for (const f of files) {
    const raw = await fileToDataURL(f);
    const comp = await compressImage(raw, 1080, 0.86);
    state.batchQueue.push({
      id: uid('q'),
      rawUrl: comp,
      category: '上衣',
      name: f.name.replace(/\.[^.]+$/, '').slice(0, 14) || '',
      color: '',
      style: '百搭',
      thickness: '轻薄',
      status: '待保存',
    });
  }
  stopCamera();
  openBatchPreview();
}

function openBatchPreview() {
  if (!state.batchQueue.length) {
    toast('先拍几张或选几张衣服照片哦');
    return;
  }
  $('#modal-batch').classList.remove('hidden');
  $('#batch-progress-box').classList.add('hidden');
  renderBatchList();
}

function renderBatchList() {
  $('#batch-total').textContent = state.batchQueue.length;
  $('#batch-list').innerHTML = state.batchQueue
    .map(
      (item, idx) => `
      <div class="batch-item" data-id="${item.id}">
        <img src="${item.rawUrl}" alt="" />
        <div class="batch-fields">
          <div style="display:flex;gap:6px;">
            <select class="bq-cat" data-idx="${idx}">
              ${['上衣', '下装', '外套', '鞋子', '配饰']
                .map((c) => `<option ${item.category === c ? 'selected' : ''}>${c}</option>`)
                .join('')}
            </select>
            <input class="bq-name flex-1" data-idx="${idx}" value="${escapeHtml(item.name)}" placeholder="名称（可留空自动识别）" />
          </div>
          <div class="batch-status">${escapeHtml(item.status)}</div>
        </div>
        <button class="icon-btn bq-del" data-idx="${idx}" style="width:30px;height:30px;font-size:15px;">×</button>
      </div>`
    )
    .join('');

  $('#batch-list').querySelectorAll('.bq-cat').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      state.batchQueue[Number(e.target.dataset.idx)].category = e.target.value;
    });
  });
  $('#batch-list').querySelectorAll('.bq-name').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      state.batchQueue[Number(e.target.dataset.idx)].name = e.target.value;
    });
  });
  $('#batch-list').querySelectorAll('.bq-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      state.batchQueue.splice(Number(e.target.dataset.idx), 1);
      renderBatchList();
      if (!state.batchQueue.length) $('#modal-batch').classList.add('hidden');
    });
  });
}

async function runBatchSaveAll() {
  const total = state.batchQueue.length;
  if (!total) return;

  const btn = $('#btn-batch-save');
  btn.disabled = true;
  $('#batch-progress-box').classList.remove('hidden');

  const useAI = state.settings.autoFlatlayAI && hasImageGenKey(state.settings);
  let done = 0;

  for (let i = 0; i < total; i++) {
    const q = state.batchQueue[i];
    const rowEl = document.querySelector(`.batch-item[data-id="${q.id}"] .batch-status`);
    const setStatus = (txt) => {
      q.status = txt;
      if (rowEl) rowEl.textContent = txt;
      $('#batch-prog-label').textContent = `第 ${i + 1}/${total} 件：${txt}`;
      $('#batch-prog-num').textContent = `${done}/${total}`;
      $('#batch-prog-fill').style.width = `${Math.round((done / total) * 100)}%`;
    };

    try {
      // Step 1: AI auto-classify if available and user hasn't filled custom name
      let aiMeta = null;
      if (hasChatKey(state.settings) && (!q.name || !q.color)) {
        setStatus('识别分类与颜色...');
        aiMeta = await autoClassifyGarment(state.settings, q.rawUrl);
      }

      const category = q.category !== '上衣' ? q.category : aiMeta?.category || q.category;
      const name = q.name?.trim() || aiMeta?.name || `${category} ${state.garments.length + 1}`;
      const color = q.color || aiMeta?.color || '';
      const style = aiMeta?.style || q.style || '百搭';
      const thickness = aiMeta?.thickness || q.thickness || '轻薄';

      // Step 2: E-commerce flat-lay generation
      let flatlayUrl = null;
      let isAiFlatlay = false;
      if (useAI) {
        setStatus('生成纯白底哑光平铺图...');
        try {
          flatlayUrl = await generateEcommerceFlatlay(state.settings, q.rawUrl, { category, name });
          isAiFlatlay = true;
        } catch {
          flatlayUrl = await buildLocalFlatlay(q.rawUrl);
        }
      } else {
        setStatus('本地白底平铺处理...');
        flatlayUrl = await buildLocalFlatlay(q.rawUrl);
      }

      const garment = {
        id: uid('g'),
        category,
        name,
        color,
        style,
        thickness,
        priceRM: null,
        wearCount: 0,
        lastWornAt: null,
        originalUrl: q.rawUrl,
        flatlayUrl,
        isAiFlatlay,
        createdAt: Date.now() + i,
      };
      await putItem('garments', garment);
      state.garments.unshift(garment);

      done++;
      setStatus(isAiFlatlay ? '✓ 已存好（AI平铺）' : '✓ 已存好（本地白底）');
    } catch (err) {
      done++;
      setStatus(`保存出错：${err.message.slice(0, 20)}`);
    }
  }

  $('#batch-prog-fill').style.width = '100%';
  $('#batch-prog-num').textContent = `${total}/${total}`;
  btn.disabled = false;
  state.batchQueue = [];
  renderWardrobe();
  setTimeout(() => {
    $('#modal-batch').classList.add('hidden');
    toast(`哼，这 ${total} 件我全给你码整齐啦！`);
  }, 500);
}

// ---------- Garment Detail ----------
function openGarmentDetail(id) {
  const g = state.garments.find((x) => x.id === id);
  if (!g) return;
  state.editingGarmentId = id;
  state.viewingOrig = false;
  $('#gd-img').src = g.flatlayUrl || g.originalUrl;
  $('#btn-gd-view-flat').classList.add('active');
  $('#btn-gd-view-orig').classList.remove('active');
  $('#gd-mode-badge').textContent = g.isAiFlatlay ? 'AI 电商平铺' : '本地白底预览';
  $('#gd-name').value = g.name || '';
  $('#gd-cat').value = g.category || '上衣';
  $('#gd-color').value = g.color || '';
  $('#gd-style').value = g.style || '';
  $('#gd-thickness').value = g.thickness || '轻薄';
  $('#gd-price').value = g.priceRM ?? '';
  $('#modal-garment').classList.remove('hidden');
}

// ---------- Lookbook Generation & Try-On ----------
async function generateAndSaveOutfit({ tempC, rainy, occasion, festival, pickOverride = null }) {
  const recentTopIds = state.outfits.slice(0, 4).map((o) => o.topId).filter(Boolean);
  let pick = pickOverride;

  if (!pick) {
    pick = localPickOutfit({
      garments: state.garments,
      tempC,
      rainy,
      occasion,
      festival,
      recentOutfitTopIds: recentTopIds,
    });
  }

  if (!pick) {
    toast('衣柜还是空的呢，先连拍几件衣服再搭呀！');
    switchTab('wardrobe');
    return null;
  }

  toast('正在生成麻布单品展示图...');
  const coverUrl = await generateLookbookLinenCover({
    outerwear: pick.outerwear,
    bottom: pick.bottom,
    top: pick.top,
    shoes: pick.shoes,
    accessories: pick.accessories || [],
  });

  // Save missing gaps honestly
  for (const gap of pick.missingGaps || []) {
    const gapName = typeof gap === 'string' ? gap : gap.item;
    if (!gapName) continue;
    const exists = state.gaps.some((g) => !g.bought && g.item === gapName);
    if (!exists) {
      const gItem = {
        id: uid('gap'),
        item: gapName,
        reason: typeof gap === 'string' ? '搭配缺口' : gap.reason || '搭配缺口',
        estimatedRM: typeof gap === 'string' ? null : gap.estimatedRM || null,
        bought: false,
        createdAt: Date.now(),
      };
      await putItem('gaps', gItem);
      state.gaps.unshift(gItem);
    }
  }

  const outfit = {
    id: uid('o'),
    title: pick.title || `${tempC}°C ${occasion}`,
    tempC,
    rainy,
    occasion,
    festival,
    topId: pick.top?.id || null,
    outerwearId: pick.outerwear?.id || null,
    bottomId: pick.bottom?.id || null,
    shoesId: pick.shoes?.id || null,
    accessoryIds: (pick.accessories || []).map((a) => a.id).filter(Boolean),
    missingGaps: pick.missingGaps || [],
    coverUrl,
    tryonUrl: null,
    wornCount: 0,
    createdAt: Date.now(),
  };

  await putItem('outfits', outfit);
  state.outfits.unshift(outfit);
  renderLookbook();
  renderGaps();
  renderWardrobe();
  return { outfit, pick };
}

async function handleGenerateTryOn(outfitId, btnEl) {
  const o = state.outfits.find((x) => x.id === outfitId);
  if (!o) return;
  if (!hasImageGenKey(state.settings)) {
    toast('先去右上角 ⚙️ 填写 Gemini API Key 才能画本人上身图哦');
    $('#modal-settings').classList.remove('hidden');
    return;
  }
  const origText = btnEl.textContent;
  btnEl.disabled = true;
  btnEl.textContent = '绘制上身图中...';

  try {
    const ids = [o.outerwearId, o.topId, o.bottomId, o.shoesId, ...(o.accessoryIds || [])].filter(Boolean);
    const items = ids.map((id) => state.garments.find((g) => g.id === id)).filter(Boolean);
    const tryonUrl = await generateTryOnPhoto({
      settings: state.settings,
      profile: state.profile,
      garments: items,
      occasion: o.occasion,
      tempC: o.tempC,
    });
    o.tryonUrl = tryonUrl;
    await putItem('outfits', o);
    renderLookbook();
    toast('上身效果图好啦！左滑看你本人上身～');
  } catch (err) {
    toast(`上身图生成失败：${err.message.slice(0, 48)}`, 4000);
  } finally {
    btnEl.disabled = false;
    btnEl.textContent = origText;
  }
}

async function handleMarkOutfitWorn(outfitId) {
  const o = state.outfits.find((x) => x.id === outfitId);
  if (!o) return;
  o.wornCount = (o.wornCount || 0) + 1;
  o.lastWornAt = Date.now();
  await putItem('outfits', o);

  // Increment rotation counters on each garment used
  for (const gid of [o.topId, o.outerwearId, o.bottomId, o.shoesId, ...(o.accessoryIds || [])]) {
    if (!gid) continue;
    const g = state.garments.find((x) => x.id === gid);
    if (g) {
      g.wearCount = (g.wearCount || 0) + 1;
      g.lastWornAt = Date.now();
      await putItem('garments', g);
    }
  }
  renderLookbook();
  renderWardrobe();
  toast('记好啦！下次我会优先轮换别的内搭');
}

// ---------- Chat Engine ----------
async function pushMessage(role, text, extra = {}) {
  const msg = { id: uid('msg'), role, text, createdAt: Date.now(), ...extra };
  await putItem('messages', msg);
  state.messages.push(msg);
  renderChat();
  return msg;
}

async function handleChatSend(overrideText = null, overrideImg = null, overridePrice = null) {
  const input = $('#chat-input');
  const text = (overrideText ?? input.value).trim();
  const img = overrideImg ?? state.chatAttachUrl;
  const price = overridePrice ?? ($('#chat-attach-price').value || null);

  if (!text && !img) return;
  if (!overrideText) input.value = '';
  clearChatAttach();

  await pushMessage('user', text || '帮我看看这件衣服', img ? { imageUrl: img } : {});

  const notes = [];
  // Immediate local profile update detection
  const profUpd = parseProfileUpdateFromText(text);
  if (profUpd) {
    Object.assign(state.profile, profUpd, { updatedAt: Date.now() });
    await setKV('profile', state.profile);
    renderProfile();
    notes.push(`✓ 已更新身材`);
  }

  // Immediate local rule extraction
  const ruleText = parseRuleFromText(text);
  if (ruleText && !hasChatKey(state.settings)) {
    const newR = { id: uid('r'), text: ruleText, source: '纠正学到', locked: false, enabled: true, createdAt: Date.now() };
    await putItem('rules', newR);
    state.rules.push(newR);
    renderRules();
    notes.push('📝 已记住新规则');
  }

  // Online LLM path
  if (hasChatKey(state.settings)) {
    const thinking = await pushMessage('assistant', '哼，让我翻翻你的衣柜算算…');
    try {
      const systemPrompt = buildSystemPrompt({
        profile: state.profile,
        garments: state.garments,
        rules: state.rules,
        inspirations: state.inspirations,
        gaps: state.gaps,
        weather: state.weather,
        festival: $('#lb-festival').value,
        occasion: $('#lb-occasion').value,
      });

      const raw = img && /买|划算|重复|RM|价格/i.test(text + (price || ''))
        ? await runBuyCheck({
            settings: state.settings,
            systemPrompt,
            imgUrl: img,
            priceRM: price,
            note: text,
          })
        : await callChatAI({
            settings: state.settings,
            systemPrompt,
            history: state.messages.slice(-12, -1),
            userText: price ? `${text}（标价 RM ${price}）` : text,
            images: img ? [img] : [],
          });

      const { cleanText, action } = extractActionJson(raw);

      // Apply structured actions from AI
      if (action?.profileUpdate) {
        const cleanUpd = {};
        for (const [k, v] of Object.entries(action.profileUpdate)) {
          if (v !== null && v !== undefined && v !== '') cleanUpd[k] = v;
        }
        if (Object.keys(cleanUpd).length) {
          Object.assign(state.profile, cleanUpd, { updatedAt: Date.now() });
          await setKV('profile', state.profile);
          renderProfile();
          if (!notes.includes('✓ 已更新身材')) notes.push('✓ 已更新身材');
        }
      }
      if (Array.isArray(action?.newRules)) {
        for (const rt of action.newRules) {
          if (rt && !state.rules.some((x) => x.text === rt)) {
            const newR = { id: uid('r'), text: rt, source: '纠正学到', locked: false, enabled: true, createdAt: Date.now() };
            await putItem('rules', newR);
            state.rules.push(newR);
            notes.push('📝 已记住新规则');
          }
        }
        renderRules();
      }
      if (Array.isArray(action?.newGaps)) {
        for (const g of action.newGaps) {
          if (g?.item && !state.gaps.some((x) => !x.bought && x.item === g.item)) {
            const newG = {
              id: uid('gap'),
              item: g.item,
              reason: g.reason || '搭配缺口',
              estimatedRM: g.estimatedRM || null,
              bought: false,
              createdAt: Date.now(),
            };
            await putItem('gaps', newG);
            state.gaps.unshift(newG);
            notes.push(`➕ 缺口:${g.item}`);
          }
        }
        renderGaps();
        renderWardrobe();
      }
      if (action?.pickOutfit) {
        const po = action.pickOutfit;
        const pick = {
          title: po.title || `${po.tempC || state.weather?.temp || 28}°C 搭配`,
          tempC: po.tempC || state.weather?.temp || 28,
          rainy: Boolean(state.weather?.isRainy),
          occasion: po.occasion || $('#lb-occasion').value,
          festival: po.festival || $('#lb-festival').value,
          top: state.garments.find((g) => g.id === po.topId) || null,
          outerwear: state.garments.find((g) => g.id === po.outerwearId) || null,
          bottom: state.garments.find((g) => g.id === po.bottomId) || null,
          shoes: state.garments.find((g) => g.id === po.shoesId) || null,
          accessories: [],
          missingGaps: action.newGaps || [],
        };
        if (pick.top || pick.bottom || pick.outerwear) {
          await generateAndSaveOutfit({
            tempC: pick.tempC,
            rainy: pick.rainy,
            occasion: pick.occasion,
            festival: pick.festival,
            pickOverride: pick,
          });
          notes.push('👗 已存入图鉴');
        }
      }

      // Replace placeholder
      thinking.text = cleanText || '哼，收到了！';
      if (notes.length) thinking.actionNote = notes.join(' · ');
      await putItem('messages', thinking);
      renderChat();
    } catch (err) {
      thinking.text = `啧，刚才连 API 出了点小状况：${err.message}\n\n检查一下右上角 ⚙️ 里的 API Key 或模型名称吧，别急，我一直在。`;
      await putItem('messages', thinking);
      renderChat();
    }
    return;
  }

  // Offline / No-API-Key intelligent fallback (still tsundere & warm!)
  const outfitReq = parseOutfitRequest(text, state.weather?.temp ?? 28);
  if (profUpd && !outfitReq && !ruleText) {
    await pushMessage(
      'assistant',
      `行啦，身材数据我帮你改好了，下次上身图照着这个真实比例画，绝不给你乱拉高瘦！\n身高 ${state.profile.heightCm}cm / 体重 ${state.profile.weightKg}kg / 三围 ${state.profile.bustCm}-${state.profile.waistCm}-${state.profile.hipsCm} / 肩宽 ${state.profile.shoulderCm}cm / 鞋码 ${state.profile.shoeSize}`,
      { actionNote: notes.join(' · ') }
    );
    return;
  }
  if (ruleText) {
    await pushMessage(
      'assistant',
      `好好好，嘴上嫌弃你要求多，但我还是认真记进规则库了：\n「${ruleText}」\n以后搭配自动遵守，满意了吧？`,
      { actionNote: notes.join(' · ') }
    );
    return;
  }
  if (outfitReq) {
    const res = await generateAndSaveOutfit({
      tempC: outfitReq.tempC,
      rainy: outfitReq.rainy || Boolean(state.weather?.isRainy),
      occasion: $('#lb-occasion').value,
      festival: $('#lb-festival').value,
    });
    if (res) {
      await pushMessage('assistant', formatLocalOutfitReply(res.pick), {
        actionNote: [...notes, '👗 已存入图鉴'].join(' · '),
      });
    } else {
      await pushMessage(
        'assistant',
        '笨蛋，你衣柜里现在一件衣服都还没有呢！先去下方「衣柜」连拍上传当季常穿的，我才能照着平铺图给你配啊～'
      );
    }
    return;
  }

  await pushMessage(
    'assistant',
    '哼，话我都听着呢。不过你还没在右上角 ⚙️ 填 API Key，我现在只能走本地规则模式：\n• 说「今天28度下雨穿什么」→ 我直接按规则挑一套存图鉴\n• 说「身高160 体重52 腰围64」→ 自动更新身材\n• 说「以后不要搭露腰的」→ 自动记住新规则\n\n填上你的 Gemini / Claude / ChatGPT Key 后，我就能看图帮你**买前鉴重、算 RM 划不划算、生成纯白底平铺图和本人上身图**啦！',
    notes.length ? { actionNote: notes.join(' · ') } : {}
  );
}

function clearChatAttach() {
  state.chatAttachUrl = null;
  $('#chat-attach-preview').classList.add('hidden');
  $('#chat-attach-price').value = '';
  $('#file-chat-photo').value = '';
}

// ---------- Event Binding ----------
function bindEvents() {
  // Tabs
  $$('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // PWA install prompt button
  $('#btn-install-pwa').addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    $('#btn-install-pwa').classList.add('hidden');
  });

  // Wardrobe chips
  $$('#cat-chips .chip').forEach((ch) => {
    ch.addEventListener('click', () => {
      state.activeCat = ch.dataset.cat;
      renderWardrobe();
    });
  });

  $('#btn-jump-gaps').addEventListener('click', () => {
    switchTab('profile');
    setTimeout(() => $('#section-gaps').scrollIntoView({ behavior: 'smooth' }), 100);
  });

  // Quick today outfit
  $('#btn-quick-today').addEventListener('click', async () => {
    const res = await generateAndSaveOutfit({
      tempC: state.weather?.temp ?? 28,
      rainy: Boolean(state.weather?.isRainy),
      occasion: $('#lb-occasion').value,
      festival: $('#lb-festival').value,
    });
    if (res) {
      switchTab('lookbook');
      toast('今日一套已配好存入图鉴啦！');
    }
  });

  // Camera & batch upload
  $('#btn-open-camera').addEventListener('click', openCameraModal);
  $('#btn-empty-camera').addEventListener('click', openCameraModal);
  $('#btn-pick-files').addEventListener('click', () => $('#file-wardrobe-multi').click());
  $('#file-wardrobe-multi').addEventListener('change', (e) => {
    addFilesToBatchQueue(e.target.files);
    e.target.value = '';
  });
  $('#btn-cam-close').addEventListener('click', stopCamera);
  $('#btn-cam-shutter').addEventListener('click', snapCameraFrame);
  $('#btn-cam-album').addEventListener('click', () => $('#file-wardrobe-multi').click());
  $('#btn-cam-fallback-pick').addEventListener('click', () => $('#file-wardrobe-multi').click());
  $('#btn-cam-done').addEventListener('click', () => {
    stopCamera();
    openBatchPreview();
  });
  $('#btn-cam-finish').addEventListener('click', () => {
    stopCamera();
    openBatchPreview();
  });
  $('#btn-batch-close').addEventListener('click', () => $('#modal-batch').classList.add('hidden'));
  $('#btn-batch-add-more').addEventListener('click', () => {
    $('#modal-batch').classList.add('hidden');
    openCameraModal();
  });
  $('#btn-batch-save').addEventListener('click', runBatchSaveAll);

  // Garment detail modal
  $('#btn-gd-close').addEventListener('click', () => $('#modal-garment').classList.add('hidden'));
  $('#btn-gd-view-flat').addEventListener('click', () => {
    const g = state.garments.find((x) => x.id === state.editingGarmentId);
    if (!g) return;
    $('#gd-img').src = g.flatlayUrl || g.originalUrl;
    $('#btn-gd-view-flat').classList.add('active');
    $('#btn-gd-view-orig').classList.remove('active');
  });
  $('#btn-gd-view-orig').addEventListener('click', () => {
    const g = state.garments.find((x) => x.id === state.editingGarmentId);
    if (!g) return;
    $('#gd-img').src = g.originalUrl;
    $('#btn-gd-view-orig').classList.add('active');
    $('#btn-gd-view-flat').classList.remove('active');
  });
  $('#btn-gd-save').addEventListener('click', async () => {
    const g = state.garments.find((x) => x.id === state.editingGarmentId);
    if (!g) return;
    g.name = $('#gd-name').value.trim() || g.name;
    g.category = $('#gd-cat').value;
    g.color = $('#gd-color').value.trim();
    g.style = $('#gd-style').value.trim();
    g.thickness = $('#gd-thickness').value;
    g.priceRM = $('#gd-price').value ? Number($('#gd-price').value) : null;
    await putItem('garments', g);
    renderWardrobe();
    $('#modal-garment').classList.add('hidden');
    toast('单品已更新');
  });
  $('#btn-gd-worn').addEventListener('click', async () => {
    const g = state.garments.find((x) => x.id === state.editingGarmentId);
    if (!g) return;
    g.wearCount = (g.wearCount || 0) + 1;
    g.lastWornAt = Date.now();
    await putItem('garments', g);
    renderWardrobe();
    toast(`已记录穿次：${g.wearCount} 次`);
  });
  $('#btn-gd-delete').addEventListener('click', async () => {
    if (!confirm('确定从衣柜移除这件单品吗？')) return;
    await deleteItem('garments', state.editingGarmentId);
    state.garments = state.garments.filter((x) => x.id !== state.editingGarmentId);
    renderWardrobe();
    $('#modal-garment').classList.add('hidden');
    toast('已删除');
  });
  $('#btn-gd-regen').addEventListener('click', async () => {
    const g = state.garments.find((x) => x.id === state.editingGarmentId);
    if (!g) return;
    if (!hasImageGenKey(state.settings)) {
      toast('先在设置 ⚙️ 里填写 Gemini API Key 才能 AI 精修平铺图哦');
      $('#modal-settings').classList.remove('hidden');
      return;
    }
    const btn = $('#btn-gd-regen');
    btn.disabled = true;
    btn.textContent = 'AI 平铺精修中...';
    try {
      g.flatlayUrl = await generateEcommerceFlatlay(state.settings, g.originalUrl, g);
      g.isAiFlatlay = true;
      await putItem('garments', g);
      $('#gd-img').src = g.flatlayUrl;
      $('#gd-mode-badge').textContent = 'AI 电商平铺';
      renderWardrobe();
      toast('纯白底哑光平铺图搞定！');
    } catch (err) {
      toast(`平铺失败：${err.message.slice(0, 40)}`, 3600);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI 精修平铺图';
    }
  });

  // Lookbook generate button
  $('#btn-generate-outfit').addEventListener('click', async () => {
    const tempC = Number($('#lb-temp').value) || state.weather?.temp || 28;
    const rainMode = $('#lb-rain').value;
    const rainy = rainMode === 'rain' ? true : rainMode === 'dry' ? false : Boolean(state.weather?.isRainy);
    const res = await generateAndSaveOutfit({
      tempC,
      rainy,
      occasion: $('#lb-occasion').value,
      festival: $('#lb-festival').value,
    });
    if (res) toast('配好啦！左滑卡片第二张可生成上身图');
  });

  // Chat controls
  $$('.qchip[data-prompt]').forEach((b) => {
    b.addEventListener('click', () => {
      $('#chat-input').value = b.dataset.prompt;
      $('#chat-input').focus();
    });
  });
  $('#qchip-buycheck').addEventListener('click', () => $('#modal-buycheck').classList.remove('hidden'));
  $('#btn-chat-photo').addEventListener('click', () => $('#file-chat-photo').click());
  $('#file-chat-photo').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    state.chatAttachUrl = await compressImage(await fileToDataURL(f), 960, 0.85);
    $('#chat-attach-img').src = state.chatAttachUrl;
    $('#chat-attach-preview').classList.remove('hidden');
  });
  $('#btn-clear-chat-img').addEventListener('click', clearChatAttach);
  $('#btn-chat-send').addEventListener('click', () => handleChatSend());
  $('#chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleChatSend();
    }
  });

  // Buy Check modal
  $('#btn-open-buycheck').addEventListener('click', () => $('#modal-buycheck').classList.remove('hidden'));
  $('#btn-bc-close').addEventListener('click', () => $('#modal-buycheck').classList.add('hidden'));
  $('#file-bc-img').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    state.bcImgUrl = await compressImage(await fileToDataURL(f), 960, 0.85);
    $('#bc-img-preview').src = state.bcImgUrl;
    $('#bc-img-preview').classList.remove('hidden');
    $('#bc-img-ph').classList.add('hidden');
  });
  $('#btn-bc-submit').addEventListener('click', async () => {
    const cat = $('#bc-cat').value;
    const price = $('#bc-price').value;
    const note = $('#bc-note').value.trim();
    const img = state.bcImgUrl;
    if (!img && !note) {
      toast('先拍一张或写下衣服描述吧～');
      return;
    }
    $('#modal-buycheck').classList.add('hidden');
    switchTab('chat');
    const prompt = `我在外面看到这件${cat}${price ? `（RM ${price}）` : ''}${note ? `，${note}` : ''}。帮我看看有没有重复买、好不好搭配、以这个价格买划算吗？`;
    await handleChatSend(prompt, img, price);
    // Reset buycheck
    state.bcImgUrl = null;
    $('#bc-img-preview').classList.add('hidden');
    $('#bc-img-ph').classList.remove('hidden');
    $('#bc-price').value = '';
    $('#bc-note').value = '';
  });

  // Inspiration upload
  $('#btn-add-inspo').addEventListener('click', () => $('#file-inspo-multi').click());
  $('#file-inspo-multi').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    toast(`正在保存并分析 ${files.length} 张灵感图...`);
    for (const f of files) {
      const url = await compressImage(await fileToDataURL(f), 960, 0.84);
      let meta = null;
      if (state.settings.autoAnalyzeInspiration && hasChatKey(state.settings)) {
        meta = await analyzeInspirationScreenshot(state.settings, url);
      }
      const item = {
        id: uid('inspo'),
        imageUrl: url,
        title: meta?.title || '喜欢的穿搭灵感',
        tags: meta?.tags || '待分析',
        colorPalette: meta?.colorPalette || '',
        notes: meta?.notes || '',
        createdAt: Date.now(),
      };
      await putItem('inspirations', item);
      state.inspirations.unshift(item);
    }
    e.target.value = '';
    renderInspirations();
    toast('灵感已存好，以后搭配会学着你的口味来！');
  });

  // Model card slots
  $$('input[data-model-slot]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const slot = e.target.dataset.modelSlot;
      const f = e.target.files?.[0];
      if (!f) return;
      const url = await compressImage(await fileToDataURL(f), 960, 0.88);
      state.profile.modelCard = { ...(state.profile.modelCard || {}), [slot]: url };
      await setKV('profile', state.profile);
      renderProfile();
      toast('已更新你的专属模特卡照片！');
    });
  });

  // Custom home background
  $('#file-custom-bg').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    state.profile.customBackground = await compressImage(await fileToDataURL(f), 1080, 0.86);
    await setKV('profile', state.profile);
    renderProfile();
    toast('背景已换成你家的照片！');
  });
  $('#btn-reset-bg').addEventListener('click', async () => {
    state.profile.customBackground = null;
    await setKV('profile', state.profile);
    renderProfile();
    toast('已恢复默认家居玻璃门背景');
  });

  // Save profile
  $('#btn-save-profile').addEventListener('click', async () => {
    const prevCity = state.profile.city;
    state.profile = {
      ...state.profile,
      heightCm: Number($('#pf-height').value) || 160,
      weightKg: Number($('#pf-weight').value) || 52,
      bustCm: Number($('#pf-bust').value) || 84,
      waistCm: Number($('#pf-waist').value) || 65,
      hipsCm: Number($('#pf-hips').value) || 90,
      shoulderCm: Number($('#pf-shoulder').value) || 38,
      shoeSize: $('#pf-shoe').value.trim() || '37 (EU)',
      city: $('#pf-city').value,
      notes: $('#pf-notes').value.trim(),
      updatedAt: Date.now(),
    };
    await setKV('profile', state.profile);
    toast('身材与城市已保存！');
    if (prevCity !== state.profile.city) await refreshWeather();
  });

  // Manual gap & rule
  $('#btn-add-gap-manual').addEventListener('click', async () => {
    const item = prompt('缺哪件配饰或单品？（如：米色乐福鞋 / 酒红小包）');
    if (!item?.trim()) return;
    const reason = prompt('用途或理由（可选）', '搭配缺口') || '';
    const g = { id: uid('gap'), item: item.trim(), reason: reason.trim(), bought: false, createdAt: Date.now() };
    await putItem('gaps', g);
    state.gaps.unshift(g);
    renderGaps();
    renderWardrobe();
  });

  $('#btn-add-rule-manual').addEventListener('click', async () => {
    const text = prompt('输入一条新搭配规则（以后自动遵守）：');
    if (!text?.trim()) return;
    const r = { id: uid('r'), text: text.trim(), source: '手动添加', locked: false, enabled: true, createdAt: Date.now() };
    await putItem('rules', r);
    state.rules.push(r);
    renderRules();
    toast('新规则记好啦');
  });

  // Backup Export / Import
  $('#btn-export-backup').addEventListener('click', async () => {
    const json = await exportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `yijian-wardrobe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    toast('备份已导出（不含 API Key，可安全保存）');
  });
  $('#file-import-backup').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await importBackup(await f.text());
      await reloadAllData();
      renderAll();
      toast('备份恢复成功！');
    } catch (err) {
      toast(`导入失败：${err.message}`, 3500);
    }
    e.target.value = '';
  });

  // Settings Modal
  $('#btn-open-settings').addEventListener('click', () => {
    const s = state.settings;
    $('#set-provider').value = s.chatProvider || 'gemini';
    $('#set-gemini-key').value = s.geminiKey || '';
    $('#set-gemini-text').value = s.geminiTextModel || 'gemini-3.8-flash';
    $('#set-gemini-img').value = s.geminiImageModel || 'gemini-nano-banana-3';
    $('#set-claude-key').value = s.claudeKey || '';
    $('#set-claude-model').value = s.claudeModel || 'claude-sonnet-4-5';
    $('#set-openai-key').value = s.openaiKey || '';
    $('#set-openai-model').value = s.openaiModel || 'gpt-4o-mini';
    $('#set-auto-flat').checked = s.autoFlatlayAI !== false;
    $('#set-auto-inspo').checked = s.autoAnalyzeInspiration !== false;
    $('#modal-settings').classList.remove('hidden');
  });
  $('#btn-set-close').addEventListener('click', () => $('#modal-settings').classList.add('hidden'));
  $('#btn-set-save').addEventListener('click', async () => {
    state.settings = {
      chatProvider: $('#set-provider').value,
      geminiKey: $('#set-gemini-key').value.trim(),
      geminiTextModel: $('#set-gemini-text').value.trim() || 'gemini-3.8-flash',
      geminiImageModel: $('#set-gemini-img').value.trim() || 'gemini-nano-banana-3',
      claudeKey: $('#set-claude-key').value.trim(),
      claudeModel: $('#set-claude-model').value.trim() || 'claude-sonnet-4-5',
      openaiKey: $('#set-openai-key').value.trim(),
      openaiModel: $('#set-openai-model').value.trim() || 'gpt-4o-mini',
      autoFlatlayAI: $('#set-auto-flat').checked,
      autoAnalyzeInspiration: $('#set-auto-inspo').checked,
    };
    await setKV('settings', state.settings);
    $('#modal-settings').classList.add('hidden');
    toast('设置已保存在本机！');
  });
}

init();
