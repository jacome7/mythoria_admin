import Handlebars from 'handlebars';
import { buildCampaignAssets } from './localized-assets';
import { hasObsoleteCreditOffer } from './retired-credit-offers';
import { campaignAssetSchema } from '../schemas/campaigns';

const url = 'https://example.test/entry?source=email&part=2';
const vars = {
  storyTitle: 'A & B',
  firstName: 'Ana & <B>',
  physicalAddress: 'Sender, 123 Example Street',
  homepageLink: 'https://example.test',
  privacyLink: 'https://example.test/privacy',
  termsLink: 'https://example.test/terms',
  unsubscribeLink: 'https://example.test/unsubscribe',
  signUpLink: url,
  partnerPageUrl: url,
  unfinishedStoryLink: url,
};

describe.each(['draft', 'gift', 'christmas', 'father', 'couple', 'bookDay'] as const)(
  '%s campaign',
  (theme) => {
    const assets = buildCampaignAssets(theme);
    it('covers the five locales with localized subjects', () => {
      expect(assets.map((a) => a.language).sort()).toEqual([
        'de-DE',
        'en-US',
        'es-ES',
        'fr-FR',
        'pt-PT',
      ]);
      expect(new Set(assets.map((a) => a.subject)).size).toBe(5);
    });
    it.each(assets)(
      '$language renders the same message and actions with either greeting',
      (asset) => {
        expect(campaignAssetSchema.parse(asset)).toEqual(asset);
        expect(hasObsoleteCreditOffer(asset)).toBe(false);
        expect(asset.subject).not.toMatch(/[\r\n❤]/);
        for (const firstName of [vars.firstName, '']) {
          const fixture = { ...vars, firstName };
          const html = Handlebars.compile(asset.htmlBody)(fixture);
          const text = Handlebars.compile(asset.textBody)(fixture);
          const action = ['draft', 'gift', 'bookDay'].includes(theme)
            ? url
            : `https://mythoria.pt/${asset.language}/tell-your-story`;
          for (const link of [action, vars.privacyLink, vars.termsLink, vars.unsubscribeLink]) {
            expect(html).toContain(`href="${Handlebars.escapeExpression(link)}"`);
            expect(text).toContain(link);
          }
          for (const body of [html, text]) {
            expect(body).not.toMatch(/{{|,\s*!|href=""/);
            expect(body.match(/❤️/g)).toHaveLength(1);
            expect(body).toContain(vars.physicalAddress);
            expect(body.indexOf('❤️')).toBeLessThan(body.indexOf(vars.physicalAddress));
          }
          if (firstName) {
            expect(html).toContain(Handlebars.escapeExpression(firstName));
            expect(text).toContain(firstName);
          }
          if (theme === 'bookDay') expect(text).toContain(vars.storyTitle);
          expect(text).not.toContain('&amp;');
        }
      },
    );
  },
);
