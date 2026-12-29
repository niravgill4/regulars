// Stands in for the account endpoints (docs/API.md, "The account"), so the screens can be tested in every state.
import type { Page } from '@playwright/test';
import type { AccountData, PrivacySettings } from '@regulars/contracts';

export type Account = {
  data: AccountData;
  privacy: PrivacySettings;
  /** These calls get no answer. */
  down: Set<'data' | 'privacy' | 'save' | 'delete'>;
  sent: unknown[];
};

export async function account(page: Page, data: Partial<AccountData> = {}): Promise<Account> {
  const state: Account = {
    data: { email: 'owner@example.com', businesses: ['Taco Norte'], trucks: 1, locations: 2, stops: 110, first_stop: '2026-07-02', last_stop: '2026-12-27', plans: 3, card_visits: 0, ...data },
    privacy: { weather_lookup: true, ai_summaries: true, ai_summaries_configured: false }, down: new Set(), sent: [],
  };
  await page.route(/\/api\/account\/(data|privacy|delete)$/, (route) => {
    const path = route.request().url().split('/').pop() as 'data' | 'privacy' | 'delete';
    const saving = route.request().method() === 'PATCH';
    if (state.down.has(saving ? 'save' : path)) return route.abort();
    if (saving) { const patch = route.request().postDataJSON() as object; state.sent.push(patch); Object.assign(state.privacy, patch); }
    if (path === 'delete') { state.sent.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); }
    return route.fulfill({ json: path === 'data' ? state.data : state.privacy });
  });
  return state;
}
