/**
 * Malaysia Weather & Seasonal/Festival Context (powered by free Open-Meteo API)
 */

export const MALAYSIA_CITIES = [
  { name: 'Kuala Lumpur', label: '吉隆坡 (KL)', lat: 3.139, lon: 101.6869 },
  { name: 'Petaling Jaya', label: '八打灵再也 (PJ)', lat: 3.1073, lon: 101.6067 },
  { name: 'Penang', label: '槟城 (Penang)', lat: 5.4141, lon: 100.3288 },
  { name: 'Johor Bahru', label: '新山 (JB)', lat: 1.4927, lon: 103.7414 },
  { name: 'Ipoh', label: '怡保 (Ipoh)', lat: 4.5975, lon: 101.0901 },
  { name: 'Melaka', label: '马六甲 (Melaka)', lat: 2.1896, lon: 102.2501 },
  { name: 'Kota Kinabalu', label: '亚庇 (KK)', lat: 5.9804, lon: 116.0735 },
  { name: 'Kuching', label: '古晋 (Kuching)', lat: 1.5533, lon: 110.3592 },
];

export const OCCASIONS = [
  '日常休闲',
  '通勤上班 (冷气房)',
  '咖啡厅 / 约会',
  '逛商场',
  '正式晚宴 / 婚礼',
  '雨天出行',
  '运动 / 户外',
  '旅行拍照',
];

export const FESTIVALS = [
  '无特定节日',
  '农历新年 (CNY)',
  '开斋节 (Hari Raya)',
  '屠妖节 (Deepavali)',
  '圣诞节 (Christmas)',
  '中秋节 / 聚会',
  '生日 / 纪念日',
];

function wmoLabel(code) {
  if (code === 0) return { text: '晴朗暴晒', rain: false, icon: '☀️' };
  if ([1, 2].includes(code)) return { text: '多云间晴', rain: false, icon: '⛅' };
  if (code === 3) return { text: '阴天闷热', rain: false, icon: '☁️' };
  if ([45, 48].includes(code)) return { text: '雾气潮湿', rain: false, icon: '🌫️' };
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) {
    return { text: '阵雨 / 雨季', rain: true, icon: '🌧️' };
  }
  if ([95, 96, 99].includes(code)) return { text: '雷阵雨', rain: true, icon: '⛈️' };
  return { text: '热带湿润', rain: false, icon: '🌤️' };
}

export function getMalaysiaSeason(date = new Date()) {
  const m = date.getMonth() + 1;
  // Northeast monsoon Nov–Mar, inter-monsoon heavy afternoon showers Apr & Oct, drier warm May–Sep
  if ([11, 12, 1, 2, 3].includes(m)) return { key: 'rainy', label: '雨季（东北季风）' };
  if ([4, 10].includes(m)) return { key: 'rainy', label: '雨季（午后雷阵雨高发）' };
  return { key: 'summer', label: '夏天（炎热少雨）' };
}

export async function fetchMalaysiaWeather(cityName = 'Kuala Lumpur') {
  const city = MALAYSIA_CITIES.find((c) => c.name === cityName) || MALAYSIA_CITIES[0];
  const season = getMalaysiaSeason();
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=Asia%2FKuala_Lumpur&forecast_days=1`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('weather_fetch_failed');
    const data = await res.json();
    const cur = data.current || {};
    const daily = data.daily || {};
    const temp = Math.round(cur.temperature_2m ?? 29);
    const humidity = Math.round(cur.relative_humidity_2m ?? 78);
    const rainProb = Math.round((daily.precipitation_probability_max || [40])[0]);
    const wmo = wmoLabel(cur.weather_code ?? 2);
    const isRainy = wmo.rain || rainProb >= 55 || (cur.precipitation || 0) > 0.2;

    return {
      city: city.name,
      cityLabel: city.label,
      temp,
      tempMax: Math.round((daily.temperature_2m_max || [temp + 2])[0]),
      tempMin: Math.round((daily.temperature_2m_min || [temp - 3])[0]),
      humidity,
      rainProb,
      isRainy,
      condition: wmo.text,
      icon: isRainy && !wmo.rain ? '🌦️' : wmo.icon,
      season: isRainy ? '雨季' : season.key === 'rainy' ? '雨季' : '夏天',
      seasonDetail: season.label,
      live: true,
    };
  } catch {
    // Graceful offline fallback
    const fallbackRain = season.key === 'rainy';
    return {
      city: city.name,
      cityLabel: city.label,
      temp: fallbackRain ? 27 : 31,
      tempMax: fallbackRain ? 30 : 34,
      tempMin: fallbackRain ? 24 : 26,
      humidity: fallbackRain ? 84 : 70,
      rainProb: fallbackRain ? 70 : 25,
      isRainy: fallbackRain,
      condition: fallbackRain ? '雨季湿润（离线估算）' : '炎热晴朗（离线估算）',
      icon: fallbackRain ? '🌧️' : '☀️',
      season: fallbackRain ? '雨季' : '夏天',
      seasonDetail: season.label,
      live: false,
    };
  }
}

export function detectUpcomingFestival(date = new Date()) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if (m === 12 && d >= 18 && d <= 26) return '圣诞节 (Christmas)';
  if (m === 1 || (m === 2 && d <= 15)) return '农历新年 (CNY)';
  if (m === 3 && d >= 10) return '开斋节 (Hari Raya)';
  if (m === 10 && d >= 15) return '屠妖节 (Deepavali)';
  return '无特定节日';
}
