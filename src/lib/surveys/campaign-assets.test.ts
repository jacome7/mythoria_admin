import Handlebars from 'handlebars';
import { hasObsoleteCreditOffer } from '../campaigns/retired-credit-offers';
import { findMissingSurveyAssetVariables } from './asset-requirements';
import {
  getSurveyCampaignAsset,
  SURVEY_ASSET_LOCALES,
  type SurveyCampaignKind,
  type SurveyCohortKey,
  type SurveyAssetLocale,
} from './campaign-assets';

const KINDS: SurveyCampaignKind[] = ['invite', 'reminder'];
const COHORTS: SurveyCohortKey[] = ['C1', 'C2', 'C3'];

const VARIABLES = {
  firstName: 'Ana & <Rita>',
  surveyLink: 'https://mythoria.pt/en-US/survey/abc?x=1&y=2',
  surveyDeadline: 'November 30, 2026',
  surveyMinutes: 17,
  rewardDeadline: 'December 31, 2026',
  privacyLink: 'https://mythoria.pt/en-US/privacy-policy?x=1&y=2',
  termsLink: 'https://mythoria.pt/en-US/termsAndConditions?x=1&y=2',
  unsubscribeLink: 'https://mythoria.pt/api/e/unsub/user/123?x=1&y=2',
  physicalAddress: 'Mythoria Lda. | Rua A & B, Porto',
};

const COPY_EXPECTATIONS = {
  'en-US': {
    greeting: 'Hi!',
    duration: 'It takes about 17 minutes.',
    closing: 'Warmly,',
    team: 'The Mythoria Team ❤️',
    terms: 'Terms and Conditions',
    unsubscribe: 'Unsubscribe from marketing emails',
    firstStory: 'publish your first story',
    publishedStory: 'one of your published stories',
    awaitingStory: 'publish one before claiming your gift',
    sameAccount: 'in the same Mythoria account',
  },
  'pt-PT': {
    greeting: 'Olá!',
    duration: 'Demora cerca de 17 minutos.',
    closing: 'Com carinho,',
    team: 'A equipa Mythoria ❤️',
    terms: 'Termos e Condições',
    unsubscribe: 'Cancelar a subscrição de emails de marketing',
    firstStory: 'publique a sua primeira história',
    publishedStory: 'de uma das suas histórias publicadas',
    awaitingStory: 'publique uma antes de pedir a oferta',
    sameAccount: 'na mesma conta Mythoria',
  },
  'es-ES': {
    greeting: '¡Hola!',
    duration: 'Te llevará unos 17 minutos.',
    closing: 'Con cariño,',
    team: 'El equipo de Mythoria ❤️',
    terms: 'Términos y condiciones',
    unsubscribe: 'Darte de baja de los correos comerciales',
    firstStory: 'publica tu primera historia',
    publishedStory: 'de una de tus historias publicadas',
    awaitingStory: 'publica una antes de pedir tu regalo',
    sameAccount: 'en la misma cuenta de Mythoria',
  },
  'fr-FR': {
    greeting: 'Bonjour !',
    duration: 'Comptez environ 17 minutes.',
    closing: 'Chaleureusement,',
    team: 'L’équipe Mythoria ❤️',
    terms: 'Conditions générales',
    unsubscribe: 'Se désabonner des e-mails marketing',
    firstStory: 'publiez votre première histoire',
    publishedStory: 'l’une de vos histoires publiées',
    awaitingStory: 'publiez-en une avant de demander votre cadeau',
    sameAccount: 'sur le même compte Mythoria',
  },
  'de-DE': {
    greeting: 'Hallo!',
    duration: 'Das dauert etwa 17 Minuten.',
    closing: 'Herzliche Grüße',
    team: 'Dein Mythoria-Team ❤️',
    terms: 'Allgemeine Geschäftsbedingungen',
    unsubscribe: 'Werbe-E-Mails abbestellen',
    firstStory: 'veröffentliche deine erste Geschichte',
    publishedStory: 'einer deiner veröffentlichten Geschichten',
    awaitingStory: 'nach der ersten Veröffentlichung einlösen',
    sameAccount: 'im selben Mythoria-Konto',
  },
} satisfies Record<
  SurveyAssetLocale,
  {
    greeting: string;
    duration: string;
    closing: string;
    team: string;
    terms: string;
    unsubscribe: string;
    firstStory: string;
    publishedStory: string;
    awaitingStory: string;
    sameAccount: string;
  }
>;

describe('default survey campaign assets', () => {
  for (const locale of SURVEY_ASSET_LOCALES) {
    const copy = COPY_EXPECTATIONS[locale];
    for (const kind of KINDS) {
      for (const cohort of COHORTS) {
        describe(`${kind} / ${cohort} / ${locale}`, () => {
          const asset = getSurveyCampaignAsset(kind, cohort, locale);
          const renderHtml = Handlebars.compile(asset.htmlBody);
          const renderText = Handlebars.compile(asset.textBody);

          it('passes dispatch asset requirements and renders the same footer links in both formats', () => {
            expect(findMissingSurveyAssetVariables(asset)).toEqual([]);
            expect(hasObsoleteCreditOffer(asset)).toBe(false);

            const html = renderHtml(VARIABLES);
            const text = renderText(VARIABLES);
            for (const name of [
              'surveyLink',
              'privacyLink',
              'termsLink',
              'unsubscribeLink',
            ] as const) {
              expect(html).toContain(`href='${Handlebars.escapeExpression(VARIABLES[name])}'`);
              expect(text).toContain(VARIABLES[name]);
            }
            expect(html).toContain(`href='https://mythoria.pt/${locale}'`);
            expect(text).toContain(`https://mythoria.pt/${locale}\n`);
            expect(html).toContain(`>${copy.terms}</a>`);
            expect(html).toContain(`>${copy.unsubscribe}</a>`);
            expect(text).toContain(`${copy.terms}: ${VARIABLES.termsLink}`);
            expect(text).toContain(`${copy.unsubscribe}: ${VARIABLES.unsubscribeLink}`);
            expect(html).toContain(Handlebars.escapeExpression(VARIABLES.physicalAddress));
            expect(text).toContain(VARIABLES.physicalAddress);
            expect(html).toContain("href='mailto:support@mythoria.pt'");
            expect(text).toContain('support@mythoria.pt');
            expect(html).not.toContain('{{');
            expect(text).not.toContain('{{');
          });

          it('renders the survey deadline and the gift redemption deadline separately before the action', () => {
            const html = renderHtml(VARIABLES);
            const text = renderText(VARIABLES);
            const body = html.slice(html.indexOf('</head>'));
            const giftIndex = body.indexOf("data-gift-card='true'");
            expect(giftIndex).toBeGreaterThan(-1);
            expect(body.indexOf(VARIABLES.surveyDeadline)).toBeGreaterThan(-1);
            expect(body.indexOf(VARIABLES.surveyDeadline)).toBeLessThan(giftIndex);
            expect(body.indexOf(VARIABLES.rewardDeadline)).toBeGreaterThan(giftIndex);
            expect(body.indexOf(VARIABLES.rewardDeadline)).toBeLessThan(
              body.indexOf('<v:roundrect'),
            );
            expect(text.indexOf(VARIABLES.surveyDeadline)).toBeGreaterThan(-1);
            expect(text.indexOf(VARIABLES.rewardDeadline)).toBeGreaterThan(
              text.indexOf(VARIABLES.surveyDeadline),
            );
            expect(text.indexOf(VARIABLES.rewardDeadline)).toBeLessThan(
              text.indexOf(VARIABLES.surveyLink),
            );
            expect(html).toContain(copy.duration);
            expect(text).toContain(copy.duration);
          });

          it('removes optional duration, deadlines and name without leaving incomplete copy', () => {
            const variables = {
              ...VARIABLES,
              firstName: '',
              surveyMinutes: '',
              surveyDeadline: '',
              rewardDeadline: '',
            };
            const html = renderHtml(variables);
            const text = renderText(variables);

            expect(html).toContain(`>${copy.greeting}</h1>`);
            expect(text).toMatch(new RegExp(`^${copy.greeting}\\n\\n`));
            expect(html).not.toMatch(/\b(?:minutes|minutos|minuten)\./i);
            expect(text).not.toMatch(/\b(?:minutes|minutos|minuten)\./i);
            expect(html).not.toMatch(/(?:until|by|até|hasta el|jusqu’au|bis zum)\s*\./i);
            expect(text).not.toMatch(/(?:until|by|até|hasta el|jusqu’au|bis zum)\s*\./i);
            expect(text).not.toContain('\n\n\n');
          });

          it('escapes the name in HTML and ends the signature with a single heart', () => {
            const html = renderHtml(VARIABLES);
            const text = renderText(VARIABLES);
            expect(html).toContain(Handlebars.escapeExpression(VARIABLES.firstName));
            expect(text).toContain(VARIABLES.firstName);
            expect(html).toContain(`${copy.closing}<br /><strong>${copy.team}</strong></p>`);
            expect(text).toContain(`\n\n${copy.closing}\n${copy.team}\n\n--\n`);
            expect(html.match(/❤️/gu)).toHaveLength(1);
            expect(text.match(/❤️/gu)).toHaveLength(1);
          });

          it('explains who can claim the gift in both formats', () => {
            const html = renderHtml(VARIABLES);
            const text = renderText(VARIABLES);
            for (const body of [html, text]) {
              expect(body).toContain(copy.sameAccount);
              if (cohort === 'C1') {
                expect(body).toContain(copy.firstStory);
              } else {
                expect(body).toContain(copy.publishedStory);
              }
              if (cohort === 'C3') {
                expect(body).toContain(copy.awaitingStory);
              }
            }
          });
        });
      }
    }

    it(`uses distinct invitation subjects and the study close date in reminder subjects for ${locale}`, () => {
      const invites = COHORTS.map((cohort) => getSurveyCampaignAsset('invite', cohort, locale));
      const reminders = COHORTS.map((cohort) => getSurveyCampaignAsset('reminder', cohort, locale));
      expect(new Set(invites.map((asset) => asset.subject)).size).toBe(COHORTS.length);
      expect(new Set(reminders.map((asset) => asset.subject)).size).toBe(1);

      const renderSubject = Handlebars.compile(reminders[0].subject);
      expect(renderSubject(VARIABLES)).toContain(VARIABLES.surveyDeadline);
      expect(renderSubject(VARIABLES)).not.toContain(VARIABLES.rewardDeadline);
      expect(renderSubject({})).toMatch(/Mythoria|Umfrage/);
      expect(renderSubject({})).not.toMatch(/\s$/);
    });
  }
});
