/** First-party campaign artwork. Only these exact names can resolve to a public asset. */
export const seasonalCampaigns = [
  {
    id: 'winter',
    title: 'Winter Health Checkup',
    campaignType: 'Seasonal',
    offerType: 'Seasonal Offer',
    startsAt: '2026-12-01T09:00:00+05:30',
    expiresAt: '2027-02-28T23:59:00+05:30',
    description:
      'Explore the health checkup packages available at Baunthiyal Path Lab this winter. Ask our team which tests are included, the current package price, and available appointments.',
    message:
      'Hello! Explore our Winter Health Checkup packages at Baunthiyal Path Lab. Reply WINTER for package details and appointment availability.',
  },
  {
    id: 'christmas',
    title: 'Christmas Health Checkup',
    campaignType: 'Festival',
    offerType: 'Festival Offer',
    startsAt: '2026-12-20T09:00:00+05:30',
    expiresAt: '2026-12-27T23:59:00+05:30',
    description:
      'Planning a checkup around Christmas? Ask Baunthiyal Path Lab about the packages, tests included, current prices and holiday appointment availability.',
    message:
      'Season’s greetings from Baunthiyal Path Lab! If you’re planning a checkup around Christmas, reply CHRISTMAS for package details and available appointments.',
  },
  {
    id: 'new-year',
    title: 'New Year 2027 Health Checkup',
    campaignType: 'Festival',
    offerType: 'Festival Offer',
    startsAt: '2027-01-01T09:00:00+05:30',
    expiresAt: '2027-01-15T23:59:00+05:30',
    description:
      'Plan a health checkup for the new year with Baunthiyal Path Lab. Ask us about available packages, what’s included, current prices and appointment times.',
    message:
      'Happy New Year from Baunthiyal Path Lab! Planning a health checkup in 2027? Reply NEW YEAR for package details and available appointments.',
  },
] as const;

export type SeasonalCampaign = (typeof seasonalCampaigns)[number];
export const seasonalBannerPath = (starter: SeasonalCampaign) => `seasonal:${starter.id}`;
export const seasonalBannerSource = (starter: SeasonalCampaign) =>
  `/campaign-starters/${starter.id}.png`;
export const seasonalCampaignForBanner = (path: string) =>
  seasonalCampaigns.find((starter) => seasonalBannerPath(starter) === path);
export const seasonalMessageDraft = (starter: SeasonalCampaign) =>
  `${starter.message}\n\nBook: {{1}}\n\nReply STOP to opt out of promotional messages.`;
