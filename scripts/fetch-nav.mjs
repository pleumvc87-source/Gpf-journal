import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';

const GPF_NAV_URL =
  process.env.GPF_NAV_URL ||
  'https://www.gpf.or.th/thai2019/About/main.php?page=memberfund&lang=th&menu=statistic';

// เรียงชื่อแผนที่เฉพาะเจาะจงไว้ก่อน เพื่อไม่ให้ "แผนตราสารหนี้" จับชนกับแผนอื่น
const PLAN_MAPPING = [
  { id: 'money-market', keyword: 'แผนเงินฝากและตราสารหนี้ระยะสั้น' },
  { id: 'global-bond', keyword: 'แผนตราสารหนี้ต่างประเทศ' },
  { id: 'bond', keyword: 'แผนตราสารหนี้' },
  { id: 'main', keyword: 'แผนลงทุนพื้นฐานทั่วไป' },
  { id: 'equity-plus', keyword: 'แผนเชิงรุก 35' },
  { id: 'growth-65', keyword: 'แผนเชิงรุก 65' },
  { id: 'growth-20', keyword: 'แผนเชิงรุก 20' },
  { id: 'target-date', keyword: 'แผนเชิงรุก 75' },
  { id: 'thai-equity', keyword: 'แผนหุ้นไทย' },
  { id: 'global-equity', keyword: 'แผนหุ้นต่างประเทศ' },
  { id: 'gold', keyword: 'แผนทองคำ' },
  { id: 'thai-reit', keyword: 'แผนกองทุนอสังหาริมทรัพย์ไทย' },
  { id: 'vayupak', keyword: 'แผนกองทุนรวมวายุภักษ์' },
  { id: 'shariah', keyword: 'แผนการลงทุนตามหลักชะรีอะฮ์' }
];

function extractThaiDate(text) {
  const m = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const [, dd, mm, yyyyStr] = m;
  let yyyy = Number(yyyyStr);
  if (yyyy > 2400) yyyy -= 543; // แปลง พ.ศ. เป็น ค.ศ.
  return `${yyyy}-${mm}-${dd}`;
}

async function run() {
  const res = await fetch(GPF_NAV_URL, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8'
    }
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while fetching GPF NAV from ${GPF_NAV_URL}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);
  const plans = [];
  let effectiveDate = null;

  $('tr').each((_, row) => {
    const cells = $(row)
      .find('th, td')
      .map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter(Boolean);

    if (cells.length < 2) return;

    const rowText = cells.join(' ');
    if (!effectiveDate && rowText.includes('วันที่ประกาศใช้')) {
      effectiveDate = extractThaiDate(rowText);
      return;
    }

    const matched = PLAN_MAPPING.find(p => rowText.includes(p.keyword));
    if (!matched || plans.some(x => x.id === matched.id)) return;

    const navStr = cells.find(c => /^\d{1,3}(?:,\d{3})*\.\d{4}$/.test(c));
    if (navStr) {
      plans.push({
        id: matched.id,
        name: matched.keyword,
        nav: Number(navStr.replace(/,/g, ''))
      });
    }
  });

  if (plans.length === 0) {
    console.error('HTML length:', html.length);
    console.error('Page title:', $('title').text().trim());
    throw new Error('ดึงข้อมูลไม่สำเร็จ: ไม่พบราคา NAV ในหน้าเว็บ (ยกเลิกการเขียนทับไฟล์เดิม)');
  }

  const now = new Date();
  const dateStr =
    effectiveDate || now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

  const latestPayload = {
    navDate: dateStr,
    updatedAt: now.toISOString(),
    source: GPF_NAV_URL,
    plans
  };

  await fs.mkdir('data', { recursive: true });
  await fs.writeFile(
    path.join('data', 'nav-latest.json'),
    JSON.stringify(latestPayload, null, 2),
    'utf-8'
  );

  const historyPath = path.join('data', 'nav-history.json');
  let history = [];
  try {
    const existing = await fs.readFile(historyPath, 'utf-8');
    history = JSON.parse(existing);
  } catch {
    history = [];
  }

  const idx = history.findIndex(item => item.navDate === dateStr);
  const record = {
    navDate: dateStr,
    navs: Object.fromEntries(plans.map(p => [p.id, p.nav]))
  };

  if (idx >= 0) {
    history[idx] = record;
  } else {
    history.push(record);
  }

  await fs.writeFile(historyPath, JSON.stringify(history, null, 2), 'utf-8');
  console.log(`Updated ${plans.length} plans for ${dateStr}`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
