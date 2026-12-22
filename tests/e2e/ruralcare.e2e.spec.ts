import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const FIXTURE_AMOXI_PHOTO = path.resolve(process.cwd(), 'tests/fixtures/real-amoxicillin.jpg');
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo@RuralCare1';

async function signInViaForm(page: Page, identifier: string, password = DEMO_PASSWORD) {
  await page.goto('/login');
  await page.fill('#login-identifier', identifier);
  await page.fill('#login-password', password);
  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/auth/login') && res.status() === 200),
    page.click('button[type="submit"]')
  ]);
}

async function createAuthedContext(browser: Browser, identifier: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await signInViaForm(page, identifier);
  await page.close();
  return ctx;
}

test.describe('Phase 6 RuralCare End-to-End, 5-Role, 6-Language, Responsive, Security & Accessibility Suite', () => {
  test('1. All 5 roles end-to-end core journey + WebSocket call isolation + PDF + OTP delivery', async ({
    browser
  }) => {
    test.setTimeout(120_000);
    const adminCtx = await createAuthedContext(browser, 'admin@ruralcare.demo');
    const patientCtx = await createAuthedContext(browser, 'patient@ruralcare.demo');
    const patient2Ctx = await createAuthedContext(browser, 'patient2@ruralcare.demo');
    const doctorCtx = await createAuthedContext(browser, 'doctor.a@ruralcare.demo');
    const pharmCtx = await createAuthedContext(browser, 'pharmacist@ruralcare.demo');
    const riderCtx = await createAuthedContext(browser, 'rider@ruralcare.demo');

    try {
      // 1) Admin verifies doctors, users, medicines/schedules, and read-only audit/safety logs
      const adminPage = await adminCtx.newPage();
      await adminPage.goto('/admin');
      await expect(adminPage.locator('#admin-heading')).toBeVisible();
      await expect(adminPage.getByText('Demo Mode — Fake data only')).toBeVisible();
      await expect(adminPage.getByText('Dr. Ananya Rao (Demo)')).toBeVisible();
      await adminPage.getByRole('button', { name: /All users/i }).click();
      await expect(adminPage.getByText('Suresh Patel (Demo)')).toBeVisible();
      await adminPage.getByRole('button', { name: /Medicines & schedules/i }).click();
      await expect(adminPage.getByText(/Only admins can add medicines/i)).toBeVisible();
      await adminPage.getByRole('button', { name: /Audit & safety logs/i }).click();
      await expect(
        adminPage.getByText(/strictly read-only, immutable in PostgreSQL, and never contain passwords or OTPs/i)
      ).toBeVisible();
      expect(await adminPage.locator('body').innerText()).not.toContain(DEMO_PASSWORD);
      await adminPage.close();

      // 2) Patient books an audio-only consultation with Dr. Ananya Rao (Demo)
      const patientPage = await patientCtx.newPage();
      await patientPage.goto('/doctors');
      await patientPage.getByRole('button', { name: /Dr\. Ananya Rao/i }).click();
      await patientPage.getByRole('button', { name: /Audio call/i }).click();

      // Step 1 -> Step 2
      await patientPage.getByRole('button', { name: 'Continue' }).click();
      await patientPage.getByLabel(/None of these apply/i).check();
      await patientPage.getByRole('button', { name: 'Continue' }).click();

      // Step 3 Consent & confirm
      await patientPage.getByLabel(/I understand and give my consent/i).check();
      await patientPage.getByRole('button', { name: /Confirm & enter call room/i }).click();

      await patientPage.waitForURL(/\/consultations\/[0-9a-f-]+$/i);
      const consultUrl = patientPage.url();
      const consultationId = consultUrl.split('/').pop()!;
      await expect(patientPage.getByText('WebSocket connected')).toBeVisible();

      // Security IDOR check: Patient 2 cannot open Patient 1's call room
      const patient2Page = await patient2Ctx.newPage();
      await patient2Page.goto(`/consultations/${consultationId}`);
      await expect(patient2Page.getByRole('alert')).toContainText(/Access denied|cannot open or join/i);
      await patient2Page.close();

      // 3) Doctor joins call room, sees Patient peer, and issues Rx
      const doctorPage = await doctorCtx.newPage();
      await doctorPage.goto(`/consultations/${consultationId}`);
      await expect(doctorPage.getByText(/connected in this room/i)).toBeVisible();
      await expect(patientPage.getByText(/connected in this room/i)).toBeVisible();

      await doctorPage.getByRole('link', { name: /Write prescription/i }).click();
      await doctorPage.waitForURL(`/consultations/${consultationId}/prescribe`);

      const medSelect = doctorPage.locator('main select').first();
      const amoxiVal = await medSelect.evaluate((el: HTMLSelectElement) => {
        const opt = Array.from(el.options).find((o) => o.text.includes('Amoxirural 500 (Demo)'));
        return opt?.value ?? '';
      });
      expect(amoxiVal).toBeTruthy();
      await medSelect.selectOption(amoxiVal);
      await doctorPage.locator('input[type="number"]').nth(1).fill('2');
      await doctorPage.getByRole('button', { name: /Sign & issue prescription/i }).click();

      await doctorPage.waitForURL(/\/prescriptions\/[0-9a-f-]+$/i);
      const rxId = doctorPage.url().split('/').pop()!;
      await expect(doctorPage.getByText('DEMO-TSMC-40219')).toBeVisible();

      // Verify Rx PDF endpoint streams real PDF bytes
      const pdfResp = await doctorPage.request.get(`/api/prescriptions/${rxId}/pdf`);
      expect(pdfResp.status()).toBe(200);
      expect(pdfResp.headers()['content-type']).toContain('application/pdf');
      const pdfBytes = await pdfResp.body();
      expect(pdfBytes.subarray(0, 4).toString()).toBe('%PDF');
      await doctorPage.close();

      // 4) Patient opens prescription, orders via COD -> captures 4-digit OTP
      await patientPage.goto(`/prescriptions/${rxId}`);
      await patientPage.getByRole('button', { name: /Order these medicines/i }).click();
      await patientPage.waitForURL('/cart');
      await patientPage.fill('#ord-address', 'House 12, Nalgonda Demo Village');
      await patientPage.fill('#ord-phone', '+919000000001');
      await patientPage.getByRole('button', { name: /Cash on Delivery/i }).click();
      await patientPage.getByLabel(/I consent to RuralCare/i).check();
      await patientPage.getByRole('button', { name: /Place order/i }).click();

      await patientPage.waitForURL(/\/orders\/[0-9a-f-]+$/i);
      const orderId = patientPage.url().split('/').pop()!;
      const otpCode = (await patientPage.getByTestId('delivery-otp-code').innerText()).trim();
      expect(otpCode).toMatch(/^\d{4}$/);

      // 5) Pharmacist proposes generic substitute -> Patient accepts -> Pharmacist approves + assigns Rider
      const pharmPage = await pharmCtx.newPage();
      await pharmPage.goto('/pharmacist');
      const orderCard = pharmPage.locator('article', { hasText: orderId.slice(0, 0) }).first();
      void orderCard;
      const orderSummaryResp = await patientPage.request.get(`/api/orders/${orderId}`);
      const orderNumber = (await orderSummaryResp.json()).order.order_number as string;

      const targetPharmCard = pharmPage.locator('article', { hasText: `#${orderNumber}` });
      await expect(targetPharmCard).toBeVisible();
      await targetPharmCard.getByRole('button', { name: /Suggest generic substitute/i }).click();
      await targetPharmCard
        .getByLabel(/I confirm this substitute has the exact same active salt/i)
        .check();
      await targetPharmCard.getByRole('button', { name: /Confirm & send to patient/i }).click();
      await expect(targetPharmCard.getByRole('button', { name: /Approve order/i })).toBeDisabled();

      // Patient reloads order & accepts generic substitute (₹104.00)
      await patientPage.reload();
      await expect(patientPage.getByText(/Generic substitute suggested by pharmacist/i)).toBeVisible();
      await patientPage.getByRole('button', { name: /Accept substitute/i }).click();
      await expect(patientPage.getByText('₹104.00').first()).toBeVisible();

      // Pharmacist reloads, assigns Kiran Goud (Demo), and approves
      await pharmPage.reload();
      const approvedCard = pharmPage.locator('article', { hasText: `#${orderNumber}` });
      const kiranOption = approvedCard.locator('select option', { hasText: 'Kiran Goud (Demo)' });
      const kiranVal = await kiranOption.getAttribute('value');
      await approvedCard.locator('select').selectOption(kiranVal!);
      await approvedCard.getByRole('button', { name: /Approve order/i }).click();
      await expect(approvedCard).toContainText('PHARMACIST_APPROVED');
      await pharmPage.close();

      // 6) Rider checks privacy, dispatches, triggers wrong OTP warning, then confirms real OTP
      const riderPage = await riderCtx.newPage();
      await riderPage.goto('/rider');
      const riderCard = riderPage.locator('article', { hasText: `#${orderNumber}` });
      await expect(riderCard).toBeVisible();
      const riderText = await riderCard.innerText();
      expect(riderText).not.toContain('Amoxicillin');
      expect(riderText).not.toContain(otpCode);

      await riderCard.getByRole('button', { name: /Mark out for delivery/i }).click();
      await expect(riderCard).toContainText('OUT_FOR_DELIVERY');

      const wrongOtp = otpCode === '0000' ? '1111' : '0000';
      await riderCard.locator(`#otp-${orderId}`).fill(wrongOtp);
      await riderCard.getByRole('button', { name: /Confirm delivery with OTP/i }).click();
      await expect(riderCard.getByRole('alert')).toContainText(/Incorrect delivery OTP.*4 attempt/i);

      await riderCard.locator(`#otp-${orderId}`).fill(otpCode);
      await riderCard.getByRole('button', { name: /Confirm delivery with OTP/i }).click();
      await expect(riderCard).toContainText('DELIVERED');
      await expect(riderCard).toContainText('COD_COLLECTED');
      await riderPage.close();

      // 7) Patient sees final delivered step and cleared OTP
      await patientPage.reload();
      await expect(patientPage.locator('#order-heading')).toHaveText(/Order delivered/i);
      await expect(patientPage.getByText(/OTP verified/i)).toBeVisible();
      await expect(patientPage.getByTestId('delivery-otp-code')).toHaveCount(0);
      await patientPage.close();
    } finally {
      await Promise.all([
        adminCtx.close(),
        patientCtx.close(),
        patient2Ctx.close(),
        doctorCtx.close(),
        pharmCtx.close(),
        riderCtx.close()
      ]);
    }
  });

  test('2. Client-side OCR with real medicine label photo enforces confirmation & no product matches', async ({
    browser
  }) => {
    const ctx = await createAuthedContext(browser, 'patient@ruralcare.demo');
    try {
      const page = await ctx.newPage();
      await page.goto('/scan');
      await page.getByTestId('ocr-file-input').setInputFiles(FIXTURE_AMOXI_PHOTO);

      await expect(page.getByTestId('ocr-reviewed-textarea')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('ocr-low-confidence-warning')).toBeVisible();
      await expect(page.getByRole('button', { name: /Confirm label text/i })).toBeDisabled();

      await page.getByTestId('ocr-confirm-checkbox').check();
      await page.getByRole('button', { name: /Confirm label text/i }).click();

      const resultBox = page.getByTestId('ocr-confirmed-result');
      await expect(resultBox).toBeVisible();
      await expect(resultBox).toContainText('Text read from your label. Ask a pharmacist before ordering.');
      await expect(page.getByRole('button', { name: /Add to cart/i })).toHaveCount(0);
      expect(await resultBox.innerText()).not.toContain('Amoxirural');
    } finally {
      await ctx.close();
    }
  });

  test('3. All 6 languages switch & persist across reload, and emergency symptoms trigger Call 108 hard stop', async ({
    browser
  }) => {
    const ctx = await createAuthedContext(browser, 'patient@ruralcare.demo');
    try {
      const page = await ctx.newPage();
      await page.goto('/');

      const expectedTitles: Record<'hi' | 'te' | 'ta' | 'ml' | 'kn' | 'en', string> = {
        hi: 'नमस्ते',
        te: 'నమస్కారం',
        ta: 'வணக்கம்',
        ml: 'നമസ്കാരം',
        kn: 'ನಮಸ್ಕಾರ',
        en: 'Hello'
      };

      for (const [code, prefix] of Object.entries(expectedTitles)) {
        await page.selectOption('#language-select', code);
        await expect(page.locator('#home-heading')).toContainText(prefix);
        expect(await page.evaluate(() => document.documentElement.lang)).toBe(code);
        await page.reload();
        await expect(page.locator('#home-heading')).toContainText(prefix);
      }

      // Emergency 108 hard stop
      await page.goto('/doctors');
      await page.getByRole('button', { name: /Video call/i }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByLabel(/Chest pain or pressure/i).check();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.locator('#emergency-stop-heading')).toHaveText(/Call 108/i);
    } finally {
      await ctx.close();
    }
  });

  test('4. Responsive layouts (1280x800 laptop & 390x844 phone), keyboard navigation & WCAG AA accessibility', async ({
    browser
  }) => {
    test.setTimeout(120_000);
    const patientCtx = await createAuthedContext(browser, 'patient@ruralcare.demo');
    const staffRoleRoutes = [
      { email: 'doctor.a@ruralcare.demo', route: '/doctor' },
      { email: 'pharmacist@ruralcare.demo', route: '/pharmacist' },
      { email: 'rider@ruralcare.demo', route: '/rider' },
      { email: 'admin@ruralcare.demo', route: '/admin' }
    ];

    const assertViewportAndA11y = async (page: Page, route: string, vp: { width: number; height: number }) => {
      await page.setViewportSize(vp);
      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Horizontal overflow on ${route} at ${vp.width}px`).toBe(false);

      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      const severe = axeResults.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(
        severe,
        `Serious/critical a11y violations on ${route} (${vp.width}px): ${JSON.stringify(
          severe.map((s) => ({ id: s.id, help: s.help, nodes: s.nodes.length }))
        )}`
      ).toEqual([]);
    };

    try {
      const page = await patientCtx.newPage();
      const patientRoutes = ['/', '/doctors', '/medicines', '/family', '/scan', '/cart', '/orders'];

      for (const vp of [
        { width: 1280, height: 800 },
        { width: 390, height: 844 }
      ]) {
        for (const route of patientRoutes) {
          await assertViewportAndA11y(page, route, vp);
        }
      }

      // Keyboard Tab navigation focus check on Home
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/');
      await page.keyboard.press('Tab');
      const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
      await expect(page.evaluate(() => document.activeElement?.tagName ?? '')).resolves.toBeTruthy();
      expect(['A', 'BUTTON', 'SELECT', 'INPUT']).toContain(activeTag);
    } finally {
      await patientCtx.close();
    }

    for (const item of staffRoleRoutes) {
      const staffCtx = await createAuthedContext(browser, item.email);
      try {
        const staffPage = await staffCtx.newPage();
        for (const vp of [
          { width: 1280, height: 800 },
          { width: 390, height: 844 }
        ]) {
          await assertViewportAndA11y(staffPage, item.route, vp);
        }
      } finally {
        await staffCtx.close();
      }
    }
  });

  test('5. Security RBAC guards block unauthorized roles & verify production login hygiene', async ({
    browser
  }) => {
    const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const loginPage = await anonCtx.newPage();
      await loginPage.goto('/login');
      await expect(loginPage.getByText('Demo Mode — Fake data only')).toBeVisible();
      if (process.env.EXPECT_PROD_LOGIN === 'true') {
        await expect(loginPage.getByText(/One-click demo login/i)).toHaveCount(0);
        await expect(loginPage.getByText(/Demo@RuralCare1/i)).toHaveCount(0);
      }
    } finally {
      await anonCtx.close();
    }

    const patientCtx = await createAuthedContext(browser, 'patient@ruralcare.demo');
    try {
      const page = await patientCtx.newPage();
      for (const staffRoute of ['/pharmacist', '/rider', '/admin']) {
        await page.goto(staffRoute);
        await expect(page.locator('h1').first()).toContainText(/Access denied|Admin access required/i);
      }

      const adminApiResp = await page.request.get('/api/admin/audit-logs');
      expect(adminApiResp.status()).toBe(403);
      const riderApiResp = await page.request.get('/api/rider/orders');
      expect(riderApiResp.status()).toBe(403);
      const pharmApiResp = await page.request.get('/api/pharmacist/orders');
      expect(pharmApiResp.status()).toBe(403);
    } finally {
      await patientCtx.close();
    }
  });
});
