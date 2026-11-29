import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignSchema } from '../lib/domain';
import {
  seasonalBannerPath,
  seasonalBannerSource,
  seasonalCampaignForBanner,
  seasonalCampaigns,
} from '../lib/seasonal-campaigns';

test('seasonal starters resolve only to their own first-party image', () => {
  assert.equal(seasonalCampaigns.length, 3);
  const names = new Set(seasonalCampaigns.map((starter) => seasonalBannerPath(starter)));
  assert.equal(names.size, 3);
  for (const starter of seasonalCampaigns) {
    assert.equal(seasonalCampaignForBanner(seasonalBannerPath(starter)), starter);
    assert.match(seasonalBannerSource(starter), /^\/campaign-starters\/[a-z-]+\.png$/);
    assert.ok(Date.parse(starter.expiresAt) > Date.parse(starter.startsAt));
  }
  for (const bad of [
    'https://example.com/x.png',
    'seasonal:../logo',
    'seasonal:winter.png',
    'seasonal:unknown',
  ]) {
    assert.equal(seasonalCampaignForBanner(bad), undefined);
  }
});

test('a seasonal draft can be saved before it has a priced offer or recipients', () => {
  const draft = campaignSchema.parse({
    name: seasonalCampaigns[0].title,
    type: seasonalCampaigns[0].campaignType,
    bannerPath: seasonalBannerPath(seasonalCampaigns[0]),
    audience: { type: 'manual' },
  });
  assert.equal(draft.offerId, '');
  assert.equal(draft.templateId, '');
  assert.deepEqual(draft.audience.customerIds, []);
  assert.equal(draft.scheduledAt, null);
});
