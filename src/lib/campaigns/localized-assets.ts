import type { CampaignAssetInput } from '@/lib/schemas/campaigns';

export type CampaignTheme = 'gift' | 'christmas' | 'couple' | 'father' | 'bookDay' | 'draft';

type Copy = {
  greeting: string;
  closing: string;
  team: string;
  create: string;
  resume: string;
  findPrinter: string;
  help: string;
  terms: string;
  privacy: string;
  unsubscribe: string;
  accountReason: string;
  leadReason: string;
  draftReason: string;
  firstBook: string;
  themes: Record<CampaignTheme, [subject: string, ...paragraphs: string[]]>;
};

const copy = {
  'en-US': {
    greeting: 'Hi{{#if firstName}}, {{firstName}}{{/if}}!',
    closing: 'Warmly,',
    team: 'The Mythoria Team',
    create: 'Create my story',
    resume: 'Continue my story',
    findPrinter: 'Find a print shop',
    help: 'Need help?',
    terms: 'Terms and Conditions',
    privacy: 'Privacy Policy',
    unsubscribe: 'Unsubscribe',
    accountReason:
      'You’re receiving this email because you have a Mythoria account and receive our updates.',
    leadReason: 'This gift idea is part of Mythoria’s email series on turning memories into books.',
    draftReason: 'You’re receiving this email because you saved a draft on Mythoria.',
    firstBook:
      'Your first standard illustrated eBook is free to read online and share. Audio, PDFs, premium editions and printing cost extra.',
    themes: {
      gift: [
        'Give someone a book starring them',
        'What’s one story you always tell when you’re together? Maybe it’s the family road trip, told by the dog.',
        'Write a few lines or tell the story out loud. Pick an illustration style and see your memory become a book.',
      ],
      christmas: [
        'A Christmas story only your family can tell',
        'Think of a tradition that makes everyone smile, like the year the dog unwrapped the gifts first. Tell it in your own words and share the illustrated story with your family.',
      ],
      couple: [
        'Turn your first date into a story',
        'Who got there first? What made you both laugh? Start with one detail you both remember and turn it into a book to read together.',
      ],
      father: [
        'Give Dad his favorite story back',
        'You know that story he tells at Sunday lunch? Tell it from your side this time. Add the little detail he always leaves out.',
      ],
      bookDay: [
        'Your World Book Day printing files are here',
        'We’ve attached the cover and inside pages{{#if storyTitle}} for “{{storyTitle}}”{{/if}} as two print-ready PDFs. The files are our gift to you.',
        'Take both files to your print shop. Ask for a quote and a printed proof before you order. You arrange and pay for printing directly with the shop.',
      ],
      draft: [
        'We saved your story draft',
        'When you’re ready, you can pick up right where you left off. Even a single memory is a good place to start.',
      ],
    },
  },
  'pt-PT': {
    greeting: 'Olá{{#if firstName}}, {{firstName}}{{/if}}!',
    closing: 'Com carinho,',
    team: 'A equipa Mythoria',
    create: 'Criar a minha história',
    resume: 'Retomar a minha história',
    findPrinter: 'Encontrar uma gráfica',
    help: 'Precisa de ajuda?',
    terms: 'Termos e Condições',
    privacy: 'Política de Privacidade',
    unsubscribe: 'Cancelar subscrição',
    accountReason:
      'Recebeu este email porque tem uma conta na Mythoria e recebe as nossas novidades.',
    leadReason:
      'Esta sugestão faz parte dos emails da Mythoria com ideias para transformar memórias em livros.',
    draftReason: 'Recebeu este email porque guardou um rascunho na Mythoria.',
    firstBook:
      'O seu primeiro eBook ilustrado, na edição standard, é gratuito. Pode lê-lo online e partilhá-lo. O audiolivro, o PDF, as edições premium e a impressão são extras pagos.',
    themes: {
      gift: [
        'E se oferecesse um livro com uma história vossa?',
        'Qual é a história que contam sempre que estão juntos? Imagine, por exemplo, as férias em família contadas pelo cão lá de casa.',
        'Escreva umas linhas ou conte a história em voz alta. Escolha um estilo de ilustração e veja essa memória ganhar forma num livro.',
      ],
      christmas: [
        'Uma história de Natal que só a sua família sabe contar',
        'Lembra-se de quando o cão foi o primeiro a abrir os presentes? Escolha uma memória que vos faça sorrir e transforme-a numa história ilustrada para partilhar com a família.',
      ],
      couple: [
        'O vosso primeiro encontro dava um livro',
        'Quem chegou primeiro? O que vos fez rir? Comece por um pormenor de que ambos se lembram e crie um livro para lerem juntos.',
      ],
      father: [
        'A história preferida do seu pai, contada por si',
        'Sabe aquela história que o seu pai conta sempre ao almoço de domingo? Desta vez, conte-a à sua maneira. Até pode incluir aquele pormenor de que ele se esquece sempre.',
      ],
      bookDay: [
        'Dia Mundial do Livro · Os seus PDFs estão prontos',
        'Enviamos em anexo dois PDFs prontos a imprimir com a capa e o miolo{{#if storyTitle}} de «{{storyTitle}}»{{/if}}. Os ficheiros são uma oferta nossa.',
        'Entregue ambos à gráfica. Peça um orçamento e uma prova em papel antes de avançar. A impressão é combinada e paga diretamente à gráfica.',
      ],
      draft: [
        'Guardámos o seu rascunho',
        'Quando quiser, pode continuar a sua história onde parou. Às vezes, basta lembrar-se de um pequeno pormenor para escrever a página seguinte.',
      ],
    },
  },
  'es-ES': {
    greeting: '¡Hola{{#if firstName}}, {{firstName}}{{/if}}!',
    closing: 'Con cariño,',
    team: 'El equipo de Mythoria',
    create: 'Crear mi historia',
    resume: 'Retomar mi historia',
    findPrinter: 'Buscar una imprenta',
    help: '¿Necesitas ayuda?',
    terms: 'Términos y condiciones',
    privacy: 'Política de privacidad',
    unsubscribe: 'Cancelar suscripción',
    accountReason:
      'Recibes este correo porque tienes una cuenta en Mythoria y recibes nuestras novedades.',
    leadReason:
      'Esta sugerencia forma parte de los correos de Mythoria con ideas para convertir recuerdos en libros.',
    draftReason: 'Recibes este correo porque guardaste un borrador en Mythoria.',
    firstBook:
      'Tu primer libro digital ilustrado en edición estándar es gratis. Puedes leerlo en línea y compartirlo. El audiolibro, el PDF, las ediciones prémium y la impresión se pagan aparte.',
    themes: {
      gift: [
        '¿Y si le regalas un libro con vuestra historia?',
        '¿Qué anécdota contáis siempre que os reunís? Imagina, por ejemplo, las vacaciones en familia contadas por vuestro perro.',
        'Escribe unas líneas o cuenta la historia en voz alta. Elige un estilo de ilustración y descubre cómo ese recuerdo se convierte en un libro.',
      ],
      christmas: [
        'Una historia de Navidad que solo tu familia sabe contar',
        '¿Fue el perro el primero en abrir los regalos? Elige un recuerdo que os haga sonreír y conviértelo en una historia ilustrada para compartir en familia.',
      ],
      couple: [
        'Vuestra primera cita daría para un libro',
        '¿Quién llegó primero? ¿Qué os hizo reír? Empieza por un detalle que los dos recordéis y crea un libro para leer juntos.',
      ],
      father: [
        'La historia favorita de tu padre, contada por ti',
        '¿Recuerdas esa anécdota que tu padre cuenta cada domingo en la sobremesa? Esta vez, cuenta tu versión. Añade ese pequeño detalle que a él siempre se le olvida.',
      ],
      bookDay: [
        'Día del Libro · Ya tienes los PDF para imprimir',
        'Te regalamos los dos PDF adjuntos con la cubierta y el interior{{#if storyTitle}} de «{{storyTitle}}»{{/if}}.',
        'Lleva ambos archivos a la imprenta. Pide un presupuesto y una prueba en papel antes de hacer el pedido. Contratas y pagas la impresión directamente en la imprenta.',
      ],
      draft: [
        'Hemos guardado tu borrador',
        'Cuando quieras, puedes retomar tu historia donde la dejaste. A veces basta un pequeño detalle para empezar la siguiente página.',
      ],
    },
  },
  'fr-FR': {
    greeting: 'Bonjour{{#if firstName}} {{firstName}}{{/if}} !',
    closing: 'Chaleureusement,',
    team: 'L’équipe Mythoria',
    create: 'Créer mon histoire',
    resume: 'Reprendre mon histoire',
    findPrinter: 'Trouver un imprimeur',
    help: 'Besoin d’aide ?',
    terms: 'Conditions générales',
    privacy: 'Politique de confidentialité',
    unsubscribe: 'Se désabonner',
    accountReason:
      'Vous recevez cet e-mail car vous avez un compte Mythoria et recevez nos actualités.',
    leadReason:
      'Cette idée fait partie des e-mails de Mythoria consacrés aux souvenirs à transformer en livres.',
    draftReason: 'Vous recevez cet e-mail car vous avez enregistré un brouillon sur Mythoria.',
    firstBook:
      'Votre premier livre numérique illustré en édition standard est gratuit. Vous pouvez le lire en ligne et le partager. Le livre audio, le PDF, les éditions premium et l’impression sont payants.',
    themes: {
      gift: [
        'Et si vous offriez un livre qui raconte votre histoire ?',
        'Quelle anecdote racontez-vous chaque fois que vous vous retrouvez ? Imaginez, par exemple, les vacances en famille racontées par votre chien.',
        'Écrivez quelques lignes ou racontez ce souvenir à voix haute. Choisissez un style d’illustration et voyez votre histoire prendre vie dans un livre.',
      ],
      christmas: [
        'Un conte de Noël que seule votre famille sait raconter',
        'Cette année-là, le chien a ouvert les cadeaux avant tout le monde ? Choisissez un souvenir qui vous fait sourire et faites-en une histoire illustrée à partager en famille.',
      ],
      couple: [
        'Votre premier rendez-vous ferait un beau livre',
        'Qui est arrivé en premier ? Qu’est-ce qui vous a fait rire ? Partez d’un détail dont vous vous souvenez tous les deux pour créer un livre à lire ensemble.',
      ],
      father: [
        'L’histoire préférée de votre père, racontée par vous',
        'Vous connaissez cette anecdote que votre père raconte au déjeuner du dimanche ? Cette fois, donnez votre version, sans oublier le petit détail qu’il oublie toujours.',
      ],
      bookDay: [
        'Journée mondiale du livre · Vos PDF sont prêts',
        'Nous vous offrons les deux PDF en pièces jointes. Ils contiennent la couverture et les pages intérieures{{#if storyTitle}} de « {{storyTitle}} »{{/if}}.',
        'Remettez les deux fichiers à votre imprimeur. Demandez un devis et une épreuve papier avant de passer commande. Vous réglez directement l’impression auprès de lui.',
      ],
      draft: [
        'Votre brouillon est enregistré',
        'Quand vous le souhaitez, reprenez votre histoire là où vous en étiez. Un petit détail suffit parfois pour commencer la page suivante.',
      ],
    },
  },
  'de-DE': {
    greeting: 'Hallo{{#if firstName}} {{firstName}}{{/if}}!',
    closing: 'Herzliche Grüße',
    team: 'Dein Mythoria-Team',
    create: 'Meine Geschichte gestalten',
    resume: 'Weiterschreiben',
    findPrinter: 'Druckerei finden',
    help: 'Brauchst du Hilfe?',
    terms: 'Allgemeine Geschäftsbedingungen',
    privacy: 'Datenschutz',
    unsubscribe: 'Abmelden',
    accountReason:
      'Du erhältst diese E-Mail, weil du ein Mythoria-Konto hast und unsere Neuigkeiten abonnierst.',
    leadReason:
      'Diese Geschenkidee gehört zu unserer E-Mail-Reihe über Bücher aus persönlichen Erinnerungen.',
    draftReason: 'Du erhältst diese E-Mail, weil du bei Mythoria einen Entwurf gespeichert hast.',
    firstBook:
      'Dein erstes illustriertes E-Book in der Standardausgabe ist kostenlos. Du kannst es online lesen und teilen. Hörbuch, PDF, Premiumausgaben und Druck kosten extra.',
    themes: {
      gift: [
        'Verschenke ein Buch über eure gemeinsame Geschichte',
        'Welche Geschichte erzählt ihr immer wieder, wenn ihr euch trefft? Stell dir zum Beispiel vor, euer Hund würde vom letzten Familienurlaub erzählen.',
        'Schreib ein paar Zeilen oder erzähl die Geschichte laut. Wähle einen Illustrationsstil und erlebe, wie aus deiner Erinnerung ein Buch wird.',
      ],
      christmas: [
        'Eine Weihnachtsgeschichte, die nur deine Familie erzählen kann',
        'Hat damals der Hund als Erster die Geschenke ausgepackt? Mach aus einer Erinnerung, die euch zum Lächeln bringt, eine illustrierte Geschichte für die ganze Familie.',
      ],
      couple: [
        'Euer erstes Date als Buch',
        'Wer war zuerst da? Worüber habt ihr gelacht? Fang mit einer Kleinigkeit an, an die ihr euch beide erinnert, und gestalte ein Buch zum gemeinsamen Lesen.',
      ],
      father: [
        'Papas Lieblingsgeschichte aus deiner Sicht',
        'Du kennst die Geschichte, die dein Vater sonntags beim Essen immer erzählt? Erzähl sie diesmal aus deiner Sicht. Denk auch an das kleine Detail, das er immer vergisst.',
      ],
      bookDay: [
        'Welttag des Buches · Deine Druckdateien sind fertig',
        'Im Anhang findest du zwei kostenlose PDFs mit dem Umschlag und den Innenseiten{{#if storyTitle}} von „{{storyTitle}}“{{/if}}.',
        'Gib beide Dateien an deine Druckerei weiter. Bitte um ein Angebot und einen Probedruck, bevor du den Auftrag erteilst. Du bestellst und bezahlst den Druck direkt dort.',
      ],
      draft: [
        'Dein Entwurf ist gespeichert',
        'Wenn du möchtest, kannst du genau dort weitermachen, wo du aufgehört hast. Manchmal reicht eine kleine Erinnerung für die nächste Seite.',
      ],
    },
  },
} satisfies Record<string, Copy>;

const logo =
  'https://storage.googleapis.com/mythoria-generated-stories/logo/Logo_transparent_background_1024x683.png';

// These are editable sources for new assets. No existing campaign is selected or sent here.
export function buildCampaignAssets(theme: CampaignTheme): CampaignAssetInput[] {
  return Object.entries(copy).map(([language, content]) => {
    const [subject, ...paragraphs] = content.themes[theme];
    const cta =
      theme === 'draft'
        ? content.resume
        : theme === 'bookDay'
          ? content.findPrinter
          : content.create;
    const url =
      theme === 'draft'
        ? '{{unfinishedStoryLink}}'
        : theme === 'bookDay'
          ? '{{partnerPageUrl}}'
          : theme === 'gift'
            ? '{{signUpLink}}'
            : `https://mythoria.pt/${language}/tell-your-story`;
    const reason =
      theme === 'gift'
        ? content.leadReason
        : theme === 'draft'
          ? content.draftReason
          : content.accountReason;
    if (theme === 'gift') paragraphs.push(content.firstBook);
    const team = `${content.team} ❤️`;
    // The same reviewed copy supplies both MIME alternatives. Keep personalization
    // escaped in HTML and literal in text, including for older campaign renderers.
    const htmlBody = `<!DOCTYPE html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#faf7f1;color:#1e2b44;font:16px/1.6 Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#fff;border-radius:12px">
<tr><td align="center" style="padding:12px"><a href="{{homepageLink}}"><img src="${logo}" width="155" alt="Mythoria" style="border:0;max-width:100%"></a></td></tr>
<tr><td style="padding:0 24px 24px;font:16px/1.6 Arial,sans-serif;color:#1e2b44;overflow-wrap:anywhere">
<h1 style="font:700 26px/1.3 Georgia,serif;color:#014a70">${content.greeting}</h1>
${paragraphs.map((p) => `<p>${p}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:#014a70;color:white;text-decoration:none;padding:12px 20px;font-weight:bold;border-radius:8px">${cta}</a></p>
<p>${content.closing}<br><strong>${team}</strong></p>
<div style="padding-top:16px;border-top:1px solid #ded9ce;color:#4d5c6c;font-size:13px">
<p>${reason}<br>${content.help} <a href="mailto:hello@mythoria.pt">hello@mythoria.pt</a></p>
<p>{{physicalAddress}}</p>
<a href="{{privacyLink}}">${content.privacy}</a> · <a href="{{termsLink}}">${content.terms}</a> · <a href="{{unsubscribeLink}}">${content.unsubscribe}</a>
</div></td></tr></table></td></tr></table></body></html>`;
    const textBody = [
      content.greeting,
      '',
      ...paragraphs.flatMap((p) => [p, '']),
      `${cta} — ${url}`,
      '',
      content.closing,
      team,
      '',
      '--',
      reason,
      `${content.help} hello@mythoria.pt`,
      '{{physicalAddress}}',
      `${content.privacy} — {{privacyLink}}`,
      `${content.terms} — {{termsLink}}`,
      `${content.unsubscribe} — {{unsubscribeLink}}`,
    ]
      .join('\n')
      .replace(
        /{{(firstName|storyTitle|physicalAddress|[a-zA-Z]+Link|partnerPageUrl)}}/g,
        '{{{$1}}}',
      );
    return { language, subject, htmlBody, textBody };
  });
}
