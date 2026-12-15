/**
 * Default survey campaign email assets (PRD §7.1) in the five supported locales.
 *
 * These assets are copied into `marketing_campaign_assets` when Admin creates the survey
 * campaigns; Marketing can edit them afterwards. They are rendered by notification-engine with
 * Handlebars, so all dynamic values are template variables:
 *
 * `surveyLink`, `surveyDeadline`, `surveyMinutes`, `rewardDeadline`, `privacyLink`,
 * `termsLink`, `unsubscribeLink`, `physicalAddress` and (optional) `firstName`.
 *
 * Every email (invite and reminder, per cohort) highlights the thank-you gift in a card above
 * the call-to-action. The gift wording is cohort-specific: C1 (no story yet) can only claim it
 * after publishing a first story, so that condition is stated up front.
 *
 * Plain-text bodies use triple-stash (`{{{var}}}`) so URLs and localized dates are never
 * HTML-escaped; the HTML body uses regular escaping.
 */

export type SurveyCampaignKind = 'invite' | 'reminder';
export type SurveyCohortKey = 'C1' | 'C2' | 'C3';
export const SURVEY_ASSET_LOCALES = ['en-US', 'pt-PT', 'es-ES', 'fr-FR', 'de-DE'] as const;
export type SurveyAssetLocale = (typeof SURVEY_ASSET_LOCALES)[number];

export interface SurveyCampaignAsset {
  subject: string;
  htmlBody: string;
  textBody: string;
}

/** Copy for one email. */
interface EmailCopy {
  subject: string;
  preheader: string;
  introduction: string;
  cta: string;
}

interface LocaleCopy {
  greeting: string;
  invite: Record<SurveyCohortKey, EmailCopy>;
  /** Reminder text shared by all cohorts; the gift card below it is cohort-specific. */
  reminder: EmailCopy;
  gift: {
    title: string;
    /** Cohort-specific gift card body; `**bold**` markers become <strong>. */
    body: Record<SurveyCohortKey, string>;
    /** Contains `{{rewardDeadline}}`; only rendered when a reward deadline is set. */
    deadline: string;
  };
  /** Sentence stating the actual survey deadline; contains `{{surveyDeadline}}`. */
  deadlineNote: string;
  durationNote: string;
  signoff: [closing: string, team: string];
  footer: {
    why: string;
    contact: string;
    privacy: string;
    terms: string;
    unsubscribe: string;
    rewardTitle: string;
    rewardTerms: string;
  };
}

const SUPPORT_EMAIL = 'support@mythoria.pt';
const LOGO_URL =
  'https://storage.googleapis.com/mythoria-generated-stories/logo/Logo_transparent_background_1024x683.png';
const SITE_URL = 'https://mythoria.pt';

const COPY: Record<SurveyAssetLocale, LocaleCopy> = {
  'en-US': {
    greeting: 'Hi{{#if firstName}}, {{firstName}}{{/if}}!',
    invite: {
      C1: {
        subject: 'What would help you start your first story?',
        preheader: 'Tell us what would make it easier to get started on Mythoria.',
        introduction:
          'We’d love to know what would help you get started on your first story on Mythoria.',
        cta: 'Answer the survey',
      },
      C2: {
        subject: 'How did creating your story go?',
        preheader: 'Tell us what worked and what we could make easier.',
        introduction:
          'You’ve published a story on Mythoria. How did creating it go? Tell us what worked and what we could make easier.',
        cta: 'Answer the survey',
      },
      C3: {
        subject: 'How was your purchase on Mythoria?',
        preheader: 'Tell us what you chose and how the purchase went.',
        introduction:
          'Thank you for your purchase on Mythoria. We’d love to know why you chose it, how it went and what we could improve.',
        cta: 'Answer the survey',
      },
    },
    reminder: {
      subject: 'Your Mythoria survey{{#if surveyDeadline}} closes on {{surveyDeadline}}{{/if}}',
      preheader: 'You can return to your survey and pick up where you left off.',
      introduction:
        'You can still answer the Mythoria survey. If you’ve already started, your answers are saved.',
      cta: 'Open my survey',
    },
    gift: {
      title: 'A gift for taking part',
      body: {
        C1: 'Complete the survey and publish your first story. You can then choose a free **print-ready PDF** or **narrated audiobook** of that story.',
        C2: 'Complete the survey to choose a free **print-ready PDF** or **narrated audiobook** of one of your published stories.',
        C3: 'Complete the survey to choose a free **print-ready PDF** or **narrated audiobook** of one of your published stories. If you haven’t published a story yet, publish one before claiming your gift.',
      },
      deadline: 'Claim your gift by {{rewardDeadline}}.',
    },
    deadlineNote: 'Submit your answers by {{surveyDeadline}}.',
    durationNote: 'It takes about {{surveyMinutes}} minutes.',
    signoff: ['Warmly,', 'The Mythoria Team ❤️'],
    footer: {
      why: 'You received this email because you have a Mythoria account.',
      contact: 'Questions? Write to',
      privacy: 'Privacy Policy',
      terms: 'Terms and Conditions',
      unsubscribe: 'Unsubscribe from marketing emails',
      rewardTitle: 'About the gift',
      rewardTerms:
        'One gift per person, for an eligible story published in the same Mythoria account. Your answers don’t affect your eligibility. The gift is free and uses none of your balance.',
    },
  },

  'pt-PT': {
    greeting: 'Olá{{#if firstName}}, {{firstName}}{{/if}}!',
    invite: {
      C1: {
        subject: 'O que lhe faltou para começar a sua primeira história?',
        preheader: 'Conte-nos o que tornaria mais fácil começar na Mythoria.',
        introduction:
          'Gostávamos de saber o que lhe faltou para começar a sua primeira história na Mythoria.',
        cta: 'Responder ao inquérito',
      },
      C2: {
        subject: 'Como correu a criação da sua história?',
        preheader: 'Conte-nos do que mais gostou e o que podemos melhorar.',
        introduction:
          'Já publicou uma história na Mythoria. Conte-nos do que mais gostou ao criá-la e o que podemos tornar mais simples.',
        cta: 'Responder ao inquérito',
      },
      C3: {
        subject: 'Como correu a sua compra na Mythoria?',
        preheader: 'Conte-nos o que escolheu e como correu a compra.',
        introduction:
          'Agradecemos a sua compra na Mythoria. Gostávamos de saber o que motivou a sua escolha, como correu a compra e o que podemos melhorar.',
        cta: 'Responder ao inquérito',
      },
    },
    reminder: {
      subject: 'O seu inquérito Mythoria{{#if surveyDeadline}} termina a {{surveyDeadline}}{{/if}}',
      preheader: 'Pode voltar ao inquérito e continuar onde ficou.',
      introduction:
        'Ainda pode responder ao inquérito da Mythoria. Se já começou, as suas respostas ficaram guardadas.',
      cta: 'Abrir o meu inquérito',
    },
    gift: {
      title: 'Uma oferta para agradecer a sua participação',
      body: {
        C1: 'Conclua o inquérito e publique a sua primeira história. Depois, pode escolher gratuitamente um **PDF pronto a imprimir** ou um **audiolivro narrado** dessa história.',
        C2: 'Conclua o inquérito para escolher gratuitamente um **PDF pronto a imprimir** ou um **audiolivro narrado** de uma das suas histórias publicadas.',
        C3: 'Conclua o inquérito para escolher gratuitamente um **PDF pronto a imprimir** ou um **audiolivro narrado** de uma das suas histórias publicadas. Se ainda não publicou nenhuma, publique uma antes de pedir a oferta.',
      },
      deadline: 'Pode pedir a oferta até {{rewardDeadline}}.',
    },
    deadlineNote: 'Envie as suas respostas até {{surveyDeadline}}.',
    durationNote: 'Demora cerca de {{surveyMinutes}} minutos.',
    signoff: ['Com carinho,', 'A equipa Mythoria ❤️'],
    footer: {
      why: 'Recebeu este email porque tem uma conta na Mythoria.',
      contact: 'Tem dúvidas? Escreva-nos para',
      privacy: 'Política de Privacidade',
      terms: 'Termos e Condições',
      unsubscribe: 'Cancelar a subscrição de emails de marketing',
      rewardTitle: 'Sobre a oferta',
      rewardTerms:
        'Uma oferta por pessoa, para uma história elegível publicada na mesma conta Mythoria. A oferta não depende das suas respostas. A oferta é gratuita e não usa o seu saldo.',
    },
  },

  'es-ES': {
    greeting: '¡Hola{{#if firstName}}, {{firstName}}{{/if}}!',
    invite: {
      C1: {
        subject: '¿Qué te ayudaría a empezar tu primera historia?',
        preheader: 'Cuéntanos qué te facilitaría empezar en Mythoria.',
        introduction:
          'Nos gustaría saber qué te ayudaría a empezar tu primera historia en Mythoria.',
        cta: 'Responder a la encuesta',
      },
      C2: {
        subject: '¿Qué tal fue crear tu historia?',
        preheader: 'Cuéntanos qué te gustó y qué podemos mejorar.',
        introduction:
          'Ya has publicado una historia en Mythoria. Cuéntanos qué te gustó al crearla y qué podríamos hacer más fácil.',
        cta: 'Responder a la encuesta',
      },
      C3: {
        subject: '¿Qué tal fue tu compra en Mythoria?',
        preheader: 'Cuéntanos qué elegiste y cómo te fue con la compra.',
        introduction:
          'Gracias por tu compra en Mythoria. Nos gustaría saber por qué la elegiste, cómo te fue y qué podríamos mejorar.',
        cta: 'Responder a la encuesta',
      },
    },
    reminder: {
      subject: 'Tu encuesta de Mythoria{{#if surveyDeadline}} cierra el {{surveyDeadline}}{{/if}}',
      preheader: 'Puedes volver a la encuesta y seguir donde la dejaste.',
      introduction:
        'Todavía puedes responder a la encuesta de Mythoria. Si ya empezaste, tus respuestas están guardadas.',
      cta: 'Abrir mi encuesta',
    },
    gift: {
      title: 'Un regalo por participar',
      body: {
        C1: 'Completa la encuesta y publica tu primera historia. Después podrás elegir gratis un **PDF listo para imprimir** o un **audiolibro narrado** de esa historia.',
        C2: 'Completa la encuesta y elige gratis un **PDF listo para imprimir** o un **audiolibro narrado** de una de tus historias publicadas.',
        C3: 'Completa la encuesta y elige gratis un **PDF listo para imprimir** o un **audiolibro narrado** de una de tus historias publicadas. Si aún no has publicado ninguna, publica una antes de pedir tu regalo.',
      },
      deadline: 'Puedes pedir tu regalo hasta el {{rewardDeadline}}.',
    },
    deadlineNote: 'Envía tus respuestas hasta el {{surveyDeadline}}.',
    durationNote: 'Te llevará unos {{surveyMinutes}} minutos.',
    signoff: ['Con cariño,', 'El equipo de Mythoria ❤️'],
    footer: {
      why: 'Has recibido este correo porque tienes una cuenta en Mythoria.',
      contact: '¿Tienes dudas? Escríbenos a',
      privacy: 'Política de privacidad',
      terms: 'Términos y condiciones',
      unsubscribe: 'Darte de baja de los correos comerciales',
      rewardTitle: 'Sobre el regalo',
      rewardTerms:
        'Un regalo por persona, para una historia que cumpla los requisitos y esté publicada en la misma cuenta de Mythoria. El regalo no depende de tus respuestas. Es gratis y no utiliza tu saldo.',
    },
  },

  'fr-FR': {
    greeting: 'Bonjour{{#if firstName}}, {{firstName}}{{/if}} !',
    invite: {
      C1: {
        subject: 'Qu’est-ce qui vous aiderait à commencer votre première histoire ?',
        preheader: 'Dites-nous ce qui vous aiderait à vous lancer sur Mythoria.',
        introduction:
          'Nous aimerions savoir ce qui vous aiderait à commencer votre première histoire sur Mythoria.',
        cta: 'Répondre au questionnaire',
      },
      C2: {
        subject: 'Comment s’est passée la création de votre histoire ?',
        preheader: 'Dites-nous ce qui vous a plu et ce que nous pouvons améliorer.',
        introduction:
          'Vous avez publié une histoire sur Mythoria. Dites-nous ce qui vous a plu en la créant et ce que nous pourrions simplifier.',
        cta: 'Répondre au questionnaire',
      },
      C3: {
        subject: 'Comment s’est passé votre achat sur Mythoria ?',
        preheader: 'Dites-nous ce que vous avez choisi et comment s’est passé votre achat.',
        introduction:
          'Merci pour votre achat sur Mythoria. Dites-nous ce qui a motivé votre choix, comment s’est passé votre achat et ce que nous pourrions améliorer.',
        cta: 'Répondre au questionnaire',
      },
    },
    reminder: {
      subject:
        'Votre questionnaire Mythoria{{#if surveyDeadline}} se termine le {{surveyDeadline}}{{/if}}',
      preheader: 'Vous pouvez rouvrir votre questionnaire et reprendre là où vous en étiez.',
      introduction:
        'Vous pouvez encore répondre au questionnaire Mythoria. Si vous avez déjà commencé, vos réponses ont été enregistrées.',
      cta: 'Ouvrir mon questionnaire',
    },
    gift: {
      title: 'Un cadeau pour vous remercier',
      body: {
        C1: 'Terminez le questionnaire et publiez votre première histoire. Vous pourrez alors choisir un **PDF prêt à imprimer** ou un **livre audio narré** de cette histoire, offert par Mythoria.',
        C2: 'Terminez le questionnaire pour choisir un **PDF prêt à imprimer** ou un **livre audio narré** offert pour l’une de vos histoires publiées.',
        C3: 'Terminez le questionnaire pour choisir un **PDF prêt à imprimer** ou un **livre audio narré** offert pour l’une de vos histoires publiées. Si vous n’en avez pas encore publié, publiez-en une avant de demander votre cadeau.',
      },
      deadline: 'Vous pouvez demander votre cadeau jusqu’au {{rewardDeadline}}.',
    },
    deadlineNote: 'Envoyez vos réponses au plus tard le {{surveyDeadline}}.',
    durationNote: 'Comptez environ {{surveyMinutes}} minutes.',
    signoff: ['Chaleureusement,', 'L’équipe Mythoria ❤️'],
    footer: {
      why: 'Vous avez reçu cet e-mail parce que vous avez un compte Mythoria.',
      contact: 'Une question ? Écrivez-nous à',
      privacy: 'Politique de confidentialité',
      terms: 'Conditions générales',
      unsubscribe: 'Se désabonner des e-mails marketing',
      rewardTitle: 'À propos du cadeau',
      rewardTerms:
        'Un cadeau par personne, pour une histoire éligible publiée sur le même compte Mythoria. Vos réponses n’ont aucune incidence sur le cadeau. Il est gratuit et votre solde n’est pas débité.',
    },
  },

  'de-DE': {
    greeting: 'Hallo{{#if firstName}}, {{firstName}}{{/if}}!',
    invite: {
      C1: {
        subject: 'Was würde dir beim Start deiner ersten Geschichte helfen?',
        preheader: 'Sag uns, was dir den Einstieg bei Mythoria erleichtern würde.',
        introduction:
          'Wir würden gern wissen, was dir helfen würde, deine erste Geschichte bei Mythoria zu beginnen.',
        cta: 'Umfrage beantworten',
      },
      C2: {
        subject: 'Wie war es, deine Geschichte zu erstellen?',
        preheader: 'Sag uns, was dir gefallen hat und was wir verbessern können.',
        introduction:
          'Du hast eine Geschichte bei Mythoria veröffentlicht. Erzähl uns, was dir beim Erstellen gefallen hat und was wir einfacher machen können.',
        cta: 'Umfrage beantworten',
      },
      C3: {
        subject: 'Wie ist dein Kauf bei Mythoria gelaufen?',
        preheader: 'Sag uns, was du gewählt hast und wie der Kauf gelaufen ist.',
        introduction:
          'Danke für deinen Kauf bei Mythoria. Erzähl uns, warum du dich dafür entschieden hast, wie der Kauf lief und was wir verbessern können.',
        cta: 'Umfrage beantworten',
      },
    },
    reminder: {
      subject:
        'Deine Mythoria-Umfrage{{#if surveyDeadline}} läuft bis zum {{surveyDeadline}}{{/if}}',
      preheader: 'Du kannst zur Umfrage zurückkehren und dort weitermachen, wo du aufgehört hast.',
      introduction:
        'Du kannst die Mythoria-Umfrage noch beantworten. Wenn du schon angefangen hast, sind deine Antworten gespeichert.',
      cta: 'Meine Umfrage öffnen',
    },
    gift: {
      title: 'Ein Geschenk als Dankeschön',
      body: {
        C1: 'Schließe die Umfrage ab und veröffentliche deine erste Geschichte. Danach kannst du ein kostenloses **druckfertiges PDF** oder **eingesprochenes Hörbuch** dieser Geschichte auswählen.',
        C2: 'Schließe die Umfrage ab, um ein kostenloses **druckfertiges PDF** oder **eingesprochenes Hörbuch** einer deiner veröffentlichten Geschichten auszuwählen.',
        C3: 'Schließe die Umfrage ab, um ein kostenloses **druckfertiges PDF** oder **eingesprochenes Hörbuch** einer deiner veröffentlichten Geschichten auszuwählen. Falls du noch keine Geschichte veröffentlicht hast, kannst du dein Geschenk nach der ersten Veröffentlichung einlösen.',
      },
      deadline: 'Du kannst dein Geschenk bis zum {{rewardDeadline}} einlösen.',
    },
    deadlineNote: 'Sende deine Antworten bis zum {{surveyDeadline}} ab.',
    durationNote: 'Das dauert etwa {{surveyMinutes}} Minuten.',
    signoff: ['Herzliche Grüße', 'Dein Mythoria-Team ❤️'],
    footer: {
      why: 'Du hast diese E-Mail erhalten, weil du ein Mythoria-Konto hast.',
      contact: 'Hast du Fragen? Schreib uns an',
      privacy: 'Datenschutzerklärung',
      terms: 'Allgemeine Geschäftsbedingungen',
      unsubscribe: 'Werbe-E-Mails abbestellen',
      rewardTitle: 'Zum Geschenk',
      rewardTerms:
        'Ein Geschenk pro Person, für eine berechtigte Geschichte, die im selben Mythoria-Konto veröffentlicht wurde. Deine Antworten haben keinen Einfluss auf das Geschenk. Es ist kostenlos und dein Guthaben wird nicht belastet.',
    },
  },
};

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------

const FONT_BODY = 'Arial, sans-serif';
const FONT_TITLE = "Georgia, 'Times New Roman', serif";
const COLOR_TEXT = '#233244';
const COLOR_BRAND = '#0e3f63';
const COLOR_MUTED = '#637084';
const COLOR_BORDER = '#d9e1ee';
const COLOR_GIFT_BG = '#fff8e1';
const COLOR_GIFT_BORDER = '#f1d58a';

/** Escape only characters that are significant in HTML; leaves `{{ }}` and quotes untouched. */
function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `**bold**` → plain <strong> (inside the gift card, which already has a tinted background). */
function toHtmlStrong(value: string): string {
  return escapeHtml(value).replace(
    /\*\*(.+?)\*\*/g,
    `<strong style='color: ${COLOR_BRAND};'>$1</strong>`,
  );
}

function toText(value: string): string {
  return value.replace(/\*\*(.+?)\*\*/g, '$1');
}

/** Converts `{{var}}` to `{{{var}}}` so plain-text output is never HTML-escaped. */
function toRawHandlebars(value: string): string {
  return value.replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g, '{{{$1}}}');
}

function paragraphHtml(text: string, marginTop = 14): string {
  return `<p style='margin: ${marginTop}px 0 0 0; font-family: ${FONT_BODY}; font-size: 16px; line-height: 1.7; color: ${COLOR_TEXT};'>${escapeHtml(text)}</p>`;
}

function renderHtml(
  locale: SurveyAssetLocale,
  copy: LocaleCopy,
  email: EmailCopy,
  giftBody: string,
): string {
  const { footer, gift, signoff } = copy;
  const lang = locale.split('-')[0];

  return `<!DOCTYPE html>
<html lang='${lang}' xmlns:v='urn:schemas-microsoft-com:vml' xmlns:o='urn:schemas-microsoft-com:office:office'>
  <head>
    <meta charset='utf-8' />
    <meta name='x-apple-disable-message-reformatting' />
    <meta http-equiv='x-ua-compatible' content='ie=edge' />
    <meta name='viewport' content='width=device-width, initial-scale=1' />
    <meta name='format-detection' content='telephone=no, date=no, address=no, email=no' />
    <title>${escapeHtml(email.subject)}</title>
    <style>
      body, table, td, p, a { margin: 0; padding: 0; }
      table, td { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
      img { border: 0; line-height: 100%; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; display: block; }
      @media only screen and (min-width: 601px) {
        .desktop-pad { padding-left: 40px !important; padding-right: 40px !important; }
      }
    </style>
  </head>
  <body style='width: 100%; background-color: #f3f5f9; word-break: break-word;'>
    <div style='display: none; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px;'>${escapeHtml(email.preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
    <table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='width: 100%; background-color: #f3f5f9;'>
      <tr>
        <td align='center' style='padding: 20px 12px;'>
          <table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='width: 100%; max-width: 600px; background-color: #ffffff; border: 1px solid ${COLOR_BORDER};'>
            <tr>
              <td align='center' class='desktop-pad' style='padding: 28px 16px 8px 16px;'>
                <a href='${SITE_URL}/${locale}' target='_blank'>
                  <img src='${LOGO_URL}' width='180' alt='Mythoria' style='width: 180px; max-width: 100%;' />
                </a>
              </td>
            </tr>
            <tr>
              <td class='desktop-pad' style='padding: 16px 16px 0 16px;'>
                <h1 style="margin: 0; font-family: ${FONT_TITLE}; font-size: 26px; line-height: 1.25; color: ${COLOR_BRAND}; font-weight: 700;">${copy.greeting}</h1>
                ${paragraphHtml(email.introduction)}
                {{#if surveyDeadline}}${paragraphHtml(copy.deadlineNote)}{{/if}}
                {{#if surveyMinutes}}${paragraphHtml(copy.durationNote, 4)}{{/if}}
              </td>
            </tr>
            <tr>
              <td class='desktop-pad' style='padding: 22px 16px 0 16px;'>
                <table role='presentation' width='100%' cellpadding='0' cellspacing='0' data-gift-card='true' style='width: 100%; background-color: ${COLOR_GIFT_BG}; border: 1px solid ${COLOR_GIFT_BORDER}; border-radius: 8px;'>
                  <tr>
                    <td style='padding: 16px 18px;'>
                      <p style="margin: 0; font-family: ${FONT_TITLE}; font-size: 19px; line-height: 1.3; color: ${COLOR_BRAND}; font-weight: 700;">${escapeHtml(gift.title)}</p>
                      <p style='margin: 6px 0 0 0; font-family: ${FONT_BODY}; font-size: 15px; line-height: 1.6; color: ${COLOR_TEXT};'>${toHtmlStrong(giftBody)}</p>
                      {{#if rewardDeadline}}<p style='margin: 6px 0 0 0; font-family: ${FONT_BODY}; font-size: 15px; line-height: 1.6; color: ${COLOR_TEXT};'><strong>${escapeHtml(gift.deadline)}</strong></p>{{/if}}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class='desktop-pad' align='center' style='padding: 22px 16px 8px 16px;'>
                <!--[if mso]>
                  <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{{surveyLink}}" style="height: 48px; v-text-anchor: middle; width: 300px;" arcsize="8%" stroke="f" fillcolor="${COLOR_BRAND}">
                    <w:anchorlock />
                    <center style="font-family: Arial, sans-serif; font-size: 16px; font-weight: 700; color: #ffffff;">${escapeHtml(email.cta)}</center>
                  </v:roundrect>
                <![endif]-->
                <!--[if !mso]><!-- -->
                <a href='{{surveyLink}}' target='_blank' style='display: inline-block; background-color: ${COLOR_BRAND}; color: #ffffff; font-family: ${FONT_BODY}; font-size: 16px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 6px;'>${escapeHtml(email.cta)}</a>
                <!--<![endif]-->
              </td>
            </tr>
            <tr>
              <td class='desktop-pad' style='padding: 8px 16px 0 16px;'>
                <p style='margin: 12px 0 0 0; font-family: ${FONT_BODY}; font-size: 16px; line-height: 1.7; color: ${COLOR_TEXT};'>${escapeHtml(signoff[0])}<br /><strong>${escapeHtml(signoff[1])}</strong></p>
              </td>
            </tr>
            <tr>
              <td class='desktop-pad' style='padding: 24px 16px 28px 16px;'>
                <table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='width: 100%; border-top: 1px solid ${COLOR_BORDER};'>
                  <tr>
                    <td style='padding-top: 16px;'>
                      <p style='margin: 0; font-family: ${FONT_BODY}; font-size: 12px; line-height: 1.6; color: ${COLOR_MUTED};'><strong>${escapeHtml(footer.rewardTitle)}.</strong> ${escapeHtml(footer.rewardTerms)}</p>
                      <p style='margin: 12px 0 0 0; font-family: ${FONT_BODY}; font-size: 12px; line-height: 1.6; color: ${COLOR_MUTED};'>${escapeHtml(footer.why)} ${escapeHtml(footer.contact)} <a href='mailto:${SUPPORT_EMAIL}' style='color: ${COLOR_BRAND}; text-decoration: underline;'>${SUPPORT_EMAIL}</a>.</p>
                      <p style='margin: 6px 0 0 0; font-family: ${FONT_BODY}; font-size: 12px; line-height: 1.6; color: ${COLOR_MUTED};'><a href='{{privacyLink}}' style='color: ${COLOR_BRAND}; text-decoration: underline;'>${escapeHtml(footer.privacy)}</a> &middot; <a href='{{termsLink}}' style='color: ${COLOR_BRAND}; text-decoration: underline;'>${escapeHtml(footer.terms)}</a> &middot; <a href='{{unsubscribeLink}}' style='color: ${COLOR_BRAND}; text-decoration: underline;'>${escapeHtml(footer.unsubscribe)}</a></p>
                      <p style='margin: 6px 0 0 0; font-family: ${FONT_BODY}; font-size: 12px; line-height: 1.6; color: ${COLOR_MUTED};'><a href='${SITE_URL}/${locale}' style='color: ${COLOR_BRAND}; text-decoration: underline;'>Mythoria</a> &middot; {{physicalAddress}}</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}

function renderText(
  locale: SurveyAssetLocale,
  copy: LocaleCopy,
  email: EmailCopy,
  giftBody: string,
): string {
  const { footer, gift, signoff } = copy;
  const lines: string[] = [
    toRawHandlebars(copy.greeting),
    '',
    email.introduction,
    '',
    `{{#if surveyDeadline}}${toRawHandlebars(copy.deadlineNote)}\n\n{{/if}}{{#if surveyMinutes}}${toRawHandlebars(copy.durationNote)}\n\n{{/if}}${gift.title}`,
    `${toText(giftBody)}{{#if rewardDeadline}}\n${toRawHandlebars(gift.deadline)}{{/if}}`,
    '',
    `${email.cta}: {{{surveyLink}}}`,
    '',
    ...signoff,
    '',
    '--',
    `${footer.rewardTitle}. ${footer.rewardTerms}`,
    '',
    `${footer.why} ${footer.contact} ${SUPPORT_EMAIL}.`,
    `${footer.privacy}: {{{privacyLink}}}`,
    `${footer.terms}: {{{termsLink}}}`,
    `${footer.unsubscribe}: {{{unsubscribeLink}}}`,
    `Mythoria — ${SITE_URL}/${locale}\n{{{physicalAddress}}}`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Returns the default subject / HTML / plain-text assets for a survey campaign email.
 * Invites have cohort-specific copy; reminders share their text across cohorts but carry the
 * cohort-specific gift card (C1 can only claim the gift after publishing a first story).
 */
export function getSurveyCampaignAsset(
  kind: SurveyCampaignKind,
  cohort: SurveyCohortKey,
  locale: SurveyAssetLocale,
): SurveyCampaignAsset {
  const copy = COPY[locale];
  if (!copy) {
    throw new Error(`Unsupported survey asset locale: ${String(locale)}`);
  }
  let email: EmailCopy | undefined;
  if (kind === 'reminder') {
    email = copy.reminder;
  } else if (kind === 'invite') {
    email = copy.invite[cohort];
  }
  const giftBody = copy.gift.body[cohort];
  if (!email || !giftBody) {
    throw new Error(`Unsupported survey asset: ${String(kind)} / ${String(cohort)}`);
  }

  return {
    subject: email.subject,
    htmlBody: renderHtml(locale, copy, email, giftBody),
    textBody: renderText(locale, copy, email, giftBody),
  };
}
