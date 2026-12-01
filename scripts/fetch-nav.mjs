import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const GPF_NAV_URL =
  process.env.GPF_NAV_URL ||
  'https://www.gpf.or.th/thai2019/About/main.php?page=memberfund&lang=th&menu=statistic';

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
  if (yyyy > 2400) yyyy -= 543;
  return `${yyyy}-${mm}-${dd}`;
}

async function run() {
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      locale: 'th-TH',
      timezoneId: 'Asia/Bangkok',
      viewport: { width: 1280, height: 800 }
    });

    const page = await context.newPage();
    await page.goto(GPF_NAV_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });

    // รอให้หน้า JS Challenge / Redirect โหลดผ่านและแสดงตาราง
    await page.waitForTimeout(6000);
    try {
      await page.waitForSelector('table', { timeout: 15000 });
    } catch {
      // ดำเนินการต่อเพื่อตรวจสอบ iframe และพิมพ์ log
    }

    const allRows = [];
    for (const frame of page.frames()) {
      try {
        const rows = await frame.$$eval('tr', trs =>
          trs.map(tr =>
            Array.from(tr.querySelectorAll('th, td'))
              .map(el => el.innerText.replace(/\s+/g, ' ').trim())
              .filter(Boolean)
          )
        );
        allRows.push(...rows);
      } catch {
        // ข้าม frame ที่เข้าถึงไม่ได้
      }
    }

    const plans = [];
    let effectiveDate = null;

    for (const cells of allRows) {
      if (cells.length < 2) continue;

      const rowText = cells.join(' ');
      if (!effectiveDate && rowText.includes('วันที่ประกาศใช้')) {
        effectiveDate = extractThaiDate(rowText);
        continue;
      }

      const matched = PLAN_MAPPING.find(p => rowText.includes(p.keyword));
      if (!matched || plans.some(x => x.id === matched.id)) continue;

      const exactCell = cells.find(c => /^\d{1,3}(?:,\d{3})*\.\d{4}$/.test(c));
      const fallbackMatch = rowText.match(/\b(\d{1,3}(?:,\d{3})*\.\d{4})\b/);
      const navStr = exactCell || (fallbackMatch ? fallbackMatch[1] : null);

      if (navStr) {
        plans.push({
          id: matched.id,
          name: matched.keyword,
          nav: Number(navStr.replace(/,/g, ''))
        });
      }
    }

    if (plans.length === 0) {
      const html = await page.content();
      const bodyText = await page.evaluate(() => document.body?.innerText?.trim() || '');
      console.error('Final URL:', page.url());
      console.error('Page title:', await page.title());
      console.error('HTML length:', html.length);
      console.error('Body preview:', bodyText.slice(0, 600));
      console.error('HTML preview:', html.slice(0, 800));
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
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
