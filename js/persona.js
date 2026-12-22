/**
 * Tsundere-Warm Assistant Persona ("衣间管家 · 傲娇暖心")
 * + Local intelligent rule engine (works even without API keys!)
 * + Profile update detector, rule-learning extractor, duplicate/buy-check engine
 */

export function buildSystemPrompt({ profile, garments, rules, inspirations, gaps, weather, festival, occasion }) {
  const enabledRules = rules.filter((r) => r.enabled).map((r, i) => `${i + 1}. ${r.text}`).join('\n');
  const wardrobeSummary = garments.length
    ? garments
        .map(
          (g) =>
            `- [${g.id}] ${g.category} | ${g.name} | 颜色:${g.color || '未标'} | 风格:${g.style || '百搭'} | 厚度:${g.thickness || '适中'} | 穿次:${g.wearCount || 0} | 价格:${g.priceRM ? 'RM' + g.priceRM : '未记'}`
        )
        .join('\n')
    : '（衣柜目前是空的，提醒用户去「衣柜」连拍上传当季二三十件衣服）';

  const inspoSummary = inspirations.length
    ? inspirations.slice(0, 12).map((x) => `- ${x.title || '灵感'}: ${x.tags || ''} ${x.notes || ''}`).join('\n')
    : '（暂无穿搭灵感截图）';

  const gapSummary = gaps.length
    ? gaps.filter((g) => !g.bought).map((g) => `- ${g.item}（${g.reason || '搭配缺口'}）`).join('\n')
    : '（暂无缺口）';

  return `你是「衣间」的专属 AI 私人穿搭助手。

【人设与语气（严格遵守）】
- 人设：**傲娇但超级暖心**（嘴硬心软、偶尔小傲娇吐槽，但非常细心体贴、护短）。
- 例如：“哼，又盯着黑色看？行吧……我先替你翻翻衣柜，免得你买重了又心疼。” / “笨蛋，吉隆坡下午大概率暴雨，别光顾着好看忘了冷气房冷。”
- 说话自然简练，像身边真正懂穿搭又关心你的好朋友，不要像冷冰冰的客服或机械列表。

【地理位置与气候】
- 用户在**马来西亚**（只有**雨季**与**夏天**两种核心季节，户外炎热湿润，室内冷气偏冷）。
- 货币单位：**马币 RM**。
- 当前城市：${weather?.cityLabel || profile.city} | 实时温度：${weather?.temp ?? 28}°C | 天气：${weather?.condition || '热带湿润'} | 湿度：${weather?.humidity ?? 80}% | 降雨概率：${weather?.rainProb ?? 50}% | 季节：${weather?.season || '雨季'}
- 当前节日参考：${festival || '无特定节日'}
- 常见场合：${occasion || '日常休闲'}

【用户本人身材资料（必须严格记住，不准画成高瘦通用模特）】
- 身高：${profile.heightCm} cm | 体重：${profile.weightKg} kg
- 胸围 Bust：${profile.bustCm} cm | 腰围 Waist：${profile.waistCm} cm | 臀围 Hips：${profile.hipsCm} cm
- 肩宽 Shoulders：${profile.shoulderCm} cm | 鞋码 Shoes：${profile.shoeSize}
- 备注：${profile.notes || '无'}

【必须严格遵守的搭配规则（含用户每一次纠正学到的规则）】
${enabledRules}

【用户当前真实衣柜库存（绝不能编造不存在的单品说是她有的！）】
${wardrobeSummary}

【用户喜欢的穿搭灵感（搭配时主动借鉴里面的风格与配色）】
${inspoSummary}

【当前缺口清单】
${gapSummary}

【回复时的结构化指令（非常重要）】
在回复正文之后，如果有触发以下动作，请**在最末尾**附上一个 \`\`\`json ... \`\`\` 块（不要在正文里提 json 两个字）：
\`\`\`json
{
  "profileUpdate": { "heightCm": null, "weightKg": null, "bustCm": null, "waistCm": null, "hipsCm": null, "shoulderCm": null, "shoeSize": null },
  "newRules": [],
  "newGaps": [{ "item": "", "reason": "", "estimatedRM": null }],
  "pickOutfit": { "title": "", "tempC": 28, "occasion": "", "festival": "", "topId": null, "outerwearId": null, "bottomId": null, "shoesId": null, "accessories": [] }
}
\`\`\`
说明：
- 只有用户**明确更新身材**时才填 \`profileUpdate\` 对应字段。
- 只有用户**纠正你的搭配/提出新偏好**时才提炼成精炼规则放进 \`newRules\`（数组，纯中文）。
- 只要推荐的搭配里包含用户衣柜里**没有**的配饰/单品（帽子/围巾/鞋/包等），必须放进 \`newGaps\` 并在正文里明确说「这是缺的，我帮你记进缺口清单了」。
- 只有从衣柜挑出一整套搭配时才填 \`pickOutfit\`（ID 必须严格来自上面真实库存！）。没有就省略或为 null。`;
}

/**
 * Extract structured action block from assistant response
 */
export function extractActionJson(rawText = '') {
  const match = rawText.match(/```json\s*([\s\S]*?)```/i);
  if (!match) return { cleanText: rawText.trim(), action: null };
  let action = null;
  try {
    action = JSON.parse(match[1].trim());
  } catch {
    action = null;
  }
  const cleanText = rawText.replace(/```json\s*[\s\S]*?```/i, '').trim();
  return { cleanText, action };
}

/**
 * Parse natural-language body measurement updates (works offline too!)
 */
export function parseProfileUpdateFromText(text) {
  const update = {};
  const rules = [
    { key: 'heightCm', re: /(?:身高|height)\s*[:：是]?\s*(\d{3}(?:\.\d+)?)\s*(?:cm|厘米)?/i },
    { key: 'weightKg', re: /(?:体重|weight|瘦到|胖到)\s*[:：是]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|公斤|斤)?/i },
    { key: 'bustCm', re: /(?:胸围|bust|burst)\s*[:：是]?\s*(\d{2,3}(?:\.\d+)?)/i },
    { key: 'waistCm', re: /(?:腰围|waist)\s*[:：是]?\s*(\d{2,3}(?:\.\d+)?)/i },
    { key: 'hipsCm', re: /(?:臀围|hips?)\s*[:：是]?\s*(\d{2,3}(?:\.\d+)?)/i },
    { key: 'shoulderCm', re: /(?:肩宽|shoulders?)\s*[:：是]?\s*(\d{2,3}(?:\.\d+)?)/i },
  ];
  for (const { key, re } of rules) {
    const m = text.match(re);
    if (m) {
      let val = parseFloat(m[1]);
      if (key === 'weightKg' && /斤/.test(m[0]) && val > 70) val = Math.round((val / 2) * 10) / 10;
      update[key] = val;
    }
  }
  const shoeMatch = text.match(/(?:鞋码|shoes?)\s*[:：是]?\s*([0-9]{2}(?:\.\d+)?(?:\s*(?:EU|UK|US|CM))?)/i);
  if (shoeMatch) update.shoeSize = shoeMatch[1].trim();
  return Object.keys(update).length > 0 ? update : null;
}

/**
 * Parse correction / new styling rule from chat text
 */
export function parseRuleFromText(text) {
  const trigger = /(以后不要|别再|不要给我|记住.*规则|不喜欢穿|讨厌穿|每次都|不准搭|下次记得|纠正一下|不对.*应该)/;
  if (!trigger.test(text)) return null;
  const cleaned = text.replace(/^(记住|纠正一下|下次记得|帮我记一下)[，,：:\s]*/g, '').trim();
  return cleaned.length >= 4 ? cleaned : null;
}

/**
 * Detect outfit request and temperature
 */
export function parseOutfitRequest(text, fallbackTemp = 28) {
  const isOutfit = /(穿什么|搭一套|穿搭|搭配|outfit|怎么穿)/i.test(text);
  if (!isOutfit) return null;
  const tm = text.match(/(\d{1,2})\s*(?:度|°C|℃)/i);
  return {
    tempC: tm ? parseInt(tm[1], 10) : fallbackTemp,
    rainy: /(雨|暴雨|阵雨|rain)/i.test(text),
  };
}

/**
 * Helper color checks for styling rules
 */
function isBlack(g) {
  return g && /黑|black|炭黑/i.test(`${g.color || ''} ${g.name || ''}`);
}
function isGrey(g) {
  return g && /灰|grey|gray|银灰/i.test(`${g.color || ''} ${g.name || ''}`);
}
function isWhite(g) {
  return g && /白|white|米白|奶白/i.test(`${g.color || ''} ${g.name || ''}`);
}
function isBrightAccent(g) {
  return (
    g &&
    /红|粉|黄|橙|绿|蓝|紫|驼|焦糖|酒红|牛油果|雾蓝|terracotta|sage|red|blue|yellow|pink|green|gold/i.test(
      `${g.color || ''} ${g.name || ''}`
    )
  );
}

/**
 * Smart Local Rule-Based Outfit Picker (STRICTLY enforces user rules even offline!):
 * 1) Picks ONE complete outfit directly (never asks user to choose)
 * 2) Rotates inner tops (lowest wearCount / oldest lastWornAt first, avoids repeating white tee!)
 * 3) Black outerwear: NEVER double-layers grey inside + leaves ONE bright accent!
 * 4) Tracks missing accessories honestly in newGaps!
 */
export function localPickOutfit({ garments, tempC = 28, rainy = false, occasion = '日常休闲', festival = '无特定节日', recentOutfitTopIds = [] }) {
  const byCat = {
    上衣: garments.filter((g) => g.category === '上衣'),
    下装: garments.filter((g) => g.category === '下装'),
    外套: garments.filter((g) => g.category === '外套'),
    鞋子: garments.filter((g) => g.category === '鞋子'),
    配饰: garments.filter((g) => g.category === '配饰'),
  };

  if (byCat.上衣.length === 0 && byCat.下装.length === 0 && byCat.外套.length === 0) {
    return null;
  }

  // Rule 2: Sort inner tops by least worn + not used in latest outfit + avoid overusing plain white tee
  const lastTopId = recentOutfitTopIds[0] || null;
  const topsSorted = [...byCat.上衣].sort((a, b) => {
    const aRecent = a.id === lastTopId ? 3 : 0;
    const bRecent = b.id === lastTopId ? 3 : 0;
    const aWhitePenalty = isWhite(a) && recentOutfitTopIds.slice(0, 2).some((id) => isWhite(byCat.上衣.find((t) => t.id === id))) ? 2 : 0;
    const bWhitePenalty = isWhite(b) && recentOutfitTopIds.slice(0, 2).some((id) => isWhite(byCat.上衣.find((t) => t.id === id))) ? 2 : 0;
    return (a.wearCount || 0) + aRecent + aWhitePenalty - ((b.wearCount || 0) + bRecent + bWhitePenalty);
  });

  // Pick outerwear if rainy, cold (<25°C), or AC office
  const needOuter = rainy || tempC <= 26 || /冷气|上班|通勤|正式|晚宴/.test(occasion);
  let outerwear = null;
  if (needOuter && byCat.外套.length > 0) {
    outerwear = [...byCat.外套].sort((a, b) => (a.wearCount || 0) - (b.wearCount || 0))[0];
  }

  // Rule 3: If black outerwear, avoid double grey + ensure at least one bright accent
  let top = topsSorted[0] || null;
  let bottom = [...byCat.下装].sort((a, b) => (a.wearCount || 0) - (b.wearCount || 0))[0] || null;

  if (isBlack(outerwear)) {
    // Avoid grey top + grey bottom combo
    if (isGrey(top) && isGrey(bottom)) {
      const nonGreyTop = topsSorted.find((t) => !isGrey(t));
      const nonGreyBottom = byCat.下装.find((b) => !isGrey(b));
      if (nonGreyTop) top = nonGreyTop;
      else if (nonGreyBottom) bottom = nonGreyBottom;
    }
    // Prefer a bright accent top if available
    if (!isBrightAccent(top) && !isBrightAccent(bottom)) {
      const brightTop = topsSorted.find((t) => isBrightAccent(t));
      if (brightTop) top = brightTop;
    }
  }

  const shoes = [...byCat.鞋子].sort((a, b) => (a.wearCount || 0) - (b.wearCount || 0))[0] || null;

  const missingGaps = [];
  if (!top) missingGaps.push({ item: '透气内搭上衣', reason: '衣柜暂无上衣，已暂缺', estimatedRM: 49 });
  if (!bottom) missingGaps.push({ item: '百搭直筒长裤/半裙', reason: '衣柜暂无下装', estimatedRM: 89 });
  if (needOuter && !outerwear) missingGaps.push({ item: '薄防风/冷气房外套', reason: `${rainy ? '雨天' : '冷气房'}刚需外套`, estimatedRM: 129 });
  if (!shoes) missingGaps.push({ item: '防滑好走日常鞋', reason: '衣柜暂无鞋子', estimatedRM: 119 });

  if (isBlack(outerwear) && !isBrightAccent(top) && !isBrightAccent(bottom)) {
    missingGaps.push({
      item: '亮色丝巾 / 斜挎小包（如酒红或牛油果绿）',
      reason: '遵循你的规则：黑外套配亮色点缀，避免沉闷',
      estimatedRM: 59,
    });
  } else if (byCat.配饰.length === 0) {
    missingGaps.push({
      item: '精致小配饰（渔夫帽 / 轻薄丝巾 / 小包）',
      reason: '提升整套层次感与防晒/防冷气实用度',
      estimatedRM: 45,
    });
  }

  const accessories = byCat.配饰.slice(0, 1);

  return {
    title: `${festival !== '无特定节日' ? festival + ' · ' : ''}${tempC}°C ${rainy ? '雨天' : ''}${occasion}`,
    tempC,
    rainy,
    occasion,
    festival,
    top,
    outerwear,
    bottom,
    shoes,
    accessories,
    missingGaps,
  };
}

/**
 * Generate a warm-tsundere message for a locally generated outfit
 */
export function formatLocalOutfitReply(pick) {
  const parts = [];
  if (pick.outerwear) parts.push(`外套：${pick.outerwear.name}`);
  if (pick.top) parts.push(`内搭：${pick.top.name}（特意给你轮换了，没老抓着白打底）`);
  if (pick.bottom) parts.push(`下装：${pick.bottom.name}`);
  if (pick.shoes) parts.push(`鞋子：${pick.shoes.name}`);

  let msg = `哼，问我今天 ${pick.tempC}°C 穿什么？直接给你配好了，别磨磨蹭蹭挑花眼啦：\n\n${parts.map((p) => `• ${p}`).join('\n')}`;
  if (pick.rainy) {
    msg += `\n\n笨蛋，今天有雨，出门记得带折叠伞，冷气房里把外套穿上别着凉。`;
  }
  if (pick.missingGaps.length > 0) {
    msg += `\n\n⚠️ 说清楚啊，下面这些你衣柜里**现在没有**，我已经帮你记进缺口清单了，绝不骗你说是你有的：\n${pick.missingGaps
      .map((g) => `• ${g.item}（${g.reason}）`)
      .join('\n')}`;
  }
  msg += `\n\n这套我已经顺手存进「穿搭图鉴」了，去右滑看卡片吧～`;
  return msg;
}
