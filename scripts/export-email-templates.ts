import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCampaignAssets } from '../src/lib/campaigns/localized-assets';
import { hasObsoleteCreditOffer } from '../src/lib/campaigns/retired-credit-offers';
import { campaignAssetSchema, type CampaignAssetInput } from '../src/lib/schemas/campaigns';
import { getSurveyCampaignAsset, SURVEY_ASSET_LOCALES } from '../src/lib/surveys/campaign-assets';

// Offline only. Keep the output separate from campaign records and their send history.
const output = process.argv[2];
if (!output) throw new Error('Pass a new directory for the exported campaign templates.');
const bundles = new Map<string, CampaignAssetInput[]>();
for (const theme of ['gift', 'christmas', 'couple', 'father', 'bookDay', 'draft'] as const) {
  bundles.set(theme, buildCampaignAssets(theme));
}
for (const cohort of ['C1', 'C2', 'C3'] as const) {
  for (const kind of ['invite', 'reminder'] as const) {
    bundles.set(
      `survey-${cohort}-${kind}`,
      SURVEY_ASSET_LOCALES.map((language) => ({
        language,
        ...getSurveyCampaignAsset(kind, cohort, language),
      })),
    );
  }
}
for (const [name, assets] of bundles) {
  for (const asset of assets) {
    campaignAssetSchema.parse(asset);
    if (hasObsoleteCreditOffer(asset))
      throw new Error(`Retired offer in ${name} ${asset.language}`);
  }
}
mkdirSync(output);
for (const [name, assets] of bundles) {
  writeFileSync(join(output, `${name}.json`), JSON.stringify({ assets }, null, 2) + '\n', {
    flag: 'wx',
  });
}
