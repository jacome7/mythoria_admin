/** Matches retired Mythoria offer wording and template variables across campaign locales. */
export function hasObsoleteCreditOffer(asset: {
  subject: string;
  htmlBody: string;
  textBody: string | null;
}): boolean {
  const searchable = [asset.subject, asset.htmlBody, asset.textBody]
    .join(' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return (
    /\b(?:bonuscredits|buycredits|buy credits|credit packs?|no credits (?:spent|needed)|picked up credits|sem gastar creditos|sin gastar creditos|sans depenser de credits|ohne credits|adquiriu creditos|hecho con creditos|fait le plein de credits|credits bei mythoria)\b|\b\d+\s+(?:credits?|creditos)\b/.test(
      searchable,
    ) || /\/(?:buy-credits|purchase-credits)\b/i.test(asset.htmlBody + (asset.textBody ?? ''))
  );
}
export class RetiredCampaignOfferError extends Error {
  constructor() {
    super('Replace the retired credit offer in each affected campaign language.');
  }
}
