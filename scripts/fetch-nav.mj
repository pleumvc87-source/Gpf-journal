import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';

const GPF_NAV_URL = process.env.GPF_NAV_URL || 'https://www.gpf.or.th/thai2019/Invest/nav.php';

const PLAN_MAPPING = [
  { id: 'main', keyword: 'แผนหลัก' },
  { id: 'equity-plus', keyword: 'แผนผสมหุ้นทวี' },
  { id: 'thai-equity', keyword: 'แผนตราสารทุนไทย' },
  { id: 'global-equity', keyword: 'แผนหุ้นต่างประเทศ' },
  { id: 'gold', keyword: 'แผนทองคำ' },
  { id: 'bond', keyword: 'แผนตราสารหนี้' },
  { id: 'money-market', keyword: 'แผนตลาดเงิน' },
  { id: 'thai-reit', keyword: 'แผนอสังหาริมทรัพย์ไทย' },
  { id: 'target-date', keyword: 'แผนสมดุลตามอายุ' },
  { id: 'general-bond', keyword: 'แผนพันธบัตร' }
];

async function run() {
  const res = await fetch(GPF_NAV_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GPFJournalBot/1.0)' }
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while fetching GPF NAV`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);
  const plans = [];

  $('tr').each((_, row) => {
    const cells = $(row)
      .find('td')
      .map((__, td) => $(td).text().replace(/\s+/g, ' ').trim())
      .get();

    if (cells.length < 2) return;

    const rowText = cells.join(' ');
    const matched = PLAN_MAPPING.find(p => rowText.includes(p.keyword));
    if (!matched || plans.some(x => x.id === matched.id)) return;

    const navStr = cells.find(c => /^\d{1,3}\.\d{4}$/.test(c.replace(/,/g, '')));
    if (navStr) {
      plans.push({
        id: matched.id,
        name: matched.keyword,
        nav: Number(navStr.replace(/,/g, ''))
      });
    }
  });

  if (plans.length === 0) {
    throw new Error('ดึงข้อมูลไม่สำเร็จ: ไม่พบราคา NAV ในหน้าเว็บ (ยกเลิกการเขียนทับไฟล์เดิม)');
  }

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }); // YYYY-MM-DD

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

  // อัปเดตไฟล์ประวัติย้อนหลัง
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
