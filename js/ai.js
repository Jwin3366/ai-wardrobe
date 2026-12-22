/**
 * Unified Multi-Provider AI Engine
 * Supports:
 *  - Gemini API (Chat + Vision + Native Image Generation for Flat-lays & Exact-Person Try-On!)
 *  - Claude API (Direct Browser Access for Chat + Vision)
 *  - OpenAI API (Chat + Vision)
 */

import { toInlineBase64 } from './canvas.js';

export function hasChatKey(settings) {
  if (settings.chatProvider === 'gemini') return Boolean(settings.geminiKey?.trim());
  if (settings.chatProvider === 'claude') return Boolean(settings.claudeKey?.trim());
  if (settings.chatProvider === 'openai') return Boolean(settings.openaiKey?.trim());
  return false;
}

export function hasImageGenKey(settings) {
  return Boolean(settings.geminiKey?.trim());
}

/**
 * Send multimodal chat message to configured provider
 */
export async function callChatAI({ settings, systemPrompt, history = [], userText, images = [] }) {
  const provider = settings.chatProvider;

  if (provider === 'gemini') {
    const key = settings.geminiKey?.trim();
    if (!key) throw new Error('请先在设置中填写 Gemini API Key');
    const model = settings.geminiTextModel?.trim() || 'gemini-3.8-flash';
    const contents = [];

    for (const msg of history.slice(-10)) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.text }],
      });
    }

    const userParts = [{ text: userText }];
    for (const imgUrl of images) {
      const b = await toInlineBase64(imgUrl, 960, 0.82);
      userParts.push({ inlineData: { mimeType: b.mimeType, data: b.data } });
    }
    contents.push({ role: 'user', parts: userParts });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.75 },
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API 错误 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const parts = data.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p.text || '').join('\n').trim();
  }

  if (provider === 'claude') {
    const key = settings.claudeKey?.trim();
    if (!key) throw new Error('请先在设置中填写 Claude API Key');
    const model = settings.claudeModel?.trim() || 'claude-sonnet-4-5';
    const messages = history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    }));

    const userContent = [];
    for (const imgUrl of images) {
      const b = await toInlineBase64(imgUrl, 960, 0.82);
      userContent.push({
        type: 'image',
        source: { type: 'base64', media_type: b.mimeType, data: b.data },
      });
    }
    userContent.push({ type: 'text', text: userText });
    messages.push({ role: 'user', content: userContent });

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1200,
        system: systemPrompt,
        messages,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Claude API 错误 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    return (data.content || []).map((c) => c.text || '').join('\n').trim();
  }

  if (provider === 'openai') {
    const key = settings.openaiKey?.trim();
    if (!key) throw new Error('请先在设置中填写 OpenAI API Key');
    const model = settings.openaiModel?.trim() || 'gpt-4o-mini';
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-10).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.text,
      })),
    ];

    const userContent = [{ type: 'text', text: userText }];
    for (const imgUrl of images) {
      const b = await toInlineBase64(imgUrl, 960, 0.82);
      userContent.push({ type: 'image_url', image_url: { url: b.dataUrl } });
    }
    messages.push({ role: 'user', content: userContent });

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ model, messages, temperature: 0.75 }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API 错误 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || '';
  }

  throw new Error('未知的 AI 提供商');
}

/**
 * Call Gemini native image generation/editing endpoint
 */
async function callGeminiImage({ settings, parts }) {
  const key = settings.geminiKey?.trim();
  if (!key) throw new Error('生成图片需要在设置中填写 Gemini API Key');
  const model = settings.geminiImageModel?.trim() || 'gemini-nano-banana-3';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`图像生成失败 (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const outParts = data.candidates?.[0]?.content?.parts || [];
  const imgPart = outParts.find((p) => p.inlineData?.data);
  if (!imgPart) throw new Error('模型未返回图片，请稍后重试或检查模型名称。');
  return `data:${imgPart.inlineData.mimeType || 'image/png'};base64,${imgPart.inlineData.data}`;
}

/**
 * Auto-classify garment photo into 上衣 / 下装 / 外套 / 鞋子 / 配饰 + attributes
 */
export async function autoClassifyGarment(settings, imageDataUrl) {
  if (!hasChatKey(settings)) return null;
  const prompt = `请识别这张衣物照片，严格只输出一行 JSON（不要解释、不要 markdown 代码块）：
{"category":"上衣|下装|外套|鞋子|配饰","name":"简短中文单品名(如奶油白针织短袖)","color":"主色(如黑/米白/雾蓝/驼色)","style":"风格(如简约/通勤/休闲/甜酷)","thickness":"轻薄|适中|偏厚"}`;
  try {
    const raw = await callChatAI({
      settings,
      systemPrompt: '你是专业的服装识别与打标引擎，只输出合法 JSON。',
      userText: prompt,
      images: [imageDataUrl],
    });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const obj = JSON.parse(m[0]);
    const valid = ['上衣', '下装', '外套', '鞋子', '配饰'];
    if (!valid.includes(obj.category)) obj.category = '上衣';
    return obj;
  } catch {
    return null;
  }
}

/**
 * Generate E-COMMERCE FLAT-LAY image matching user's exact specification:
 * - Soft pure white background
 * - Complete garment laid completely flat & neatly straightened
 * - Preserve exact original color, cut, buttons/details
 * - Keep subtle natural wrinkles
 * - Matte fabric finish, NO shine/reflection
 * - NO watermark, NO text, NO model, NO hanger clutter
 */
export async function generateEcommerceFlatlay(settings, rawImageDataUrl, garmentMeta = {}) {
  const b = await toInlineBase64(rawImageDataUrl, 1024, 0.9);
  const prompt = `Transform this clothing photo into a clean minimalist e-commerce studio flat-lay product photograph.
STRICT requirements:
- Soft pure white seamless background (#FCFCFB).
- Lay the COMPLETE garment completely flat, neatly straightened, symmetrical, centered with generous clean white margin (top-down 90-degree flat-lay).
- Strictly preserve the EXACT original color, fabric, cut, silhouette, stitching, collar, pockets, buttons, and pattern from the reference photo. Do not redesign or hallucinate details.
- Keep slight subtle natural fabric wrinkles so it looks authentic and tactile.
- Strictly MATTE fabric finish — NO glossy reflections, NO harsh studio highlights.
- Remove hands, hangers, messy backgrounds, floor, bed, or extra objects.
- NO watermark, NO text, NO labels, NO price tags, NO human model.
Item hint: ${garmentMeta.category || 'clothing'} ${garmentMeta.name || ''}`.trim();

  return callGeminiImage({
    settings,
    parts: [
      { text: prompt },
      { inlineData: { mimeType: b.mimeType, data: b.data } },
    ],
  });
}

/**
 * Generate EXACT-PERSON Try-On Photo for Lookbook Slide 2!
 * Uses:
 * - User's Model Card photos (face, front, side, back) if uploaded; otherwise default model
 * - User's EXACT measurements (height, weight, bust, waist, hips, shoulders, shoes) — NEVER stretched tall & thin!
 * - Custom home background photo if uploaded; otherwise default glass-door background
 * - Exact garment FLAT-LAY images as reference (strictly follow color & cut!)
 */
export async function generateTryOnPhoto({ settings, profile, garments = [], occasion = '', tempC = 28 }) {
  const parts = [];
  const hasUserModel = Boolean(
    profile.modelCard?.front || profile.modelCard?.face || profile.modelCard?.side || profile.modelCard?.back
  );

  let prompt = `Create a realistic full-body vertical 3:4 fashion outfit try-on photograph.

CRITICAL IDENTITY & BODY PROPORTIONS RULE:
${
  hasUserModel
    ? '- Strictly use the EXACT SAME WOMAN from the uploaded model reference photos (her exact real face, facial features, hairstyle, skin tone, and real body proportions). DO NOT swap to a generic model.'
    : '- Use the default Southeast/East Asian woman from the reference image.'
}
- Body measurements MUST be faithfully respected: Height ${profile.heightCm} cm, Weight ${profile.weightKg} kg, Bust ${profile.bustCm} cm, Waist ${profile.waistCm} cm, Hips ${profile.hipsCm} cm, Shoulders ${profile.shoulderCm} cm, Shoe size ${profile.shoeSize}.
- ABSOLUTELY DO NOT elongate her legs, DO NOT make her taller or thinner, DO NOT alter her real proportions! Natural healthy realistic proportions only.

CLOTHING RULE (match flat-lay references faithfully):
- Dress her ONLY in the provided garment flat-lay reference images below.
- Match EVERY garment's exact color, cut, length, neckline, sleeves, pattern, and matte fabric texture strictly from the flat-lays — do not invent details.
- Scene: Natural candid standing pose (full body head to toe with slight headroom), suitable for Malaysia ${tempC}°C ${occasion || 'casual daily wear'}.
- Background: Place her naturally inside the provided home glass-door interior background photo with matching daylight and soft realistic floor shadows.
- Matte realistic photography, NO text, NO watermark, NO collage borders.`;

  parts.push({ text: prompt });

  // Attach model reference photos
  if (hasUserModel) {
    for (const [label, url] of [
      ['Face close-up reference', profile.modelCard.face],
      ['Front full-body reference', profile.modelCard.front],
      ['Side full-body reference', profile.modelCard.side],
      ['Back full-body reference', profile.modelCard.back],
    ]) {
      if (url) {
        const b = await toInlineBase64(url, 896, 0.88);
        parts.push({ text: label + ':' });
        parts.push({ inlineData: { mimeType: b.mimeType, data: b.data } });
      }
    }
  } else {
    try {
      const b = await toInlineBase64('./assets/default-model.jpg', 896, 0.88);
      parts.push({ text: 'Default model reference:' });
      parts.push({ inlineData: { mimeType: b.mimeType, data: b.data } });
    } catch {
      // continue without default image
    }
  }

  // Attach background photo
  const bgUrl = profile.customBackground || './assets/default-bg.jpg';
  try {
    const bgB = await toInlineBase64(bgUrl, 896, 0.86);
    parts.push({ text: 'Home glass-door background reference:' });
    parts.push({ inlineData: { mimeType: bgB.mimeType, data: bgB.data } });
  } catch {
    // ignore
  }

  // Attach exact garment flat-lay images
  for (const g of garments) {
    const src = g?.flatlayUrl || g?.originalUrl;
    if (!src) continue;
    const gb = await toInlineBase64(src, 768, 0.86);
    parts.push({ text: `Garment flat-lay (${g.category} - ${g.name}):` });
    parts.push({ inlineData: { mimeType: gb.mimeType, data: gb.data } });
  }

  return callGeminiImage({ settings, parts });
}

/**
 * Analyze outfit inspiration screenshot to extract style keywords & notes
 */
export async function analyzeInspirationScreenshot(settings, imgUrl) {
  if (!hasChatKey(settings)) return null;
  const prompt = `请分析这张穿搭灵感截图，提取核心风格以便将来给用户搭配时借鉴。只输出一行合法 JSON：
{"title":"简短风格标题(如法式松弛黑白焦糖)","tags":"3-5个逗号分隔关键词","colorPalette":"主色+点缀色","notes":"一句话总结版型/叠穿/材质亮点"}`;
  try {
    const raw = await callChatAI({
      settings,
      systemPrompt: '你是时尚造型师，专注提取穿搭灵感要点，只输出 JSON。',
      userText: prompt,
      images: [imgUrl],
    });
    const m = raw.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch {
    return null;
  }
}

/**
 * Buy-check evaluation (Duplicate? Easy to pair? Worth the price in RM?)
 */
export async function runBuyCheck({ settings, systemPrompt, imgUrl, priceRM, category, note }) {
  const userText = `我在外面逛街看到这件想买的新衣服（品类参考：${category || '未选'}，标价：${priceRM ? 'RM ' + priceRM : '未填价格'}，备注：${note || '无'}）。
请你用傲娇暖心的语气，严格对照我的真实衣柜库存，直接回答这三个问题：
1. **有没有重复买？**（对比我已有的同类/同色单品，点名说出来）
2. **买了好搭配吗？**（具体说出能和我衣柜里哪几件配成套、适不适合马来西亚雨季/夏天和冷气房）
3. **以这个价格（RM）买划算吗？**（给出「买 / 再想想 / 快放下」明确结论和预估性价比）`;

  return callChatAI({
    settings,
    systemPrompt,
    userText,
    images: imgUrl ? [imgUrl] : [],
  });
}
