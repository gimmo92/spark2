/**
 * Terms of the free plan and the data processing agreement (art. 28 GDPR), accepted at registration.
 * Legal content stays Italian in both UI languages. Bump `LEGAL_VERSION` on any substantive change:
 * the version accepted is stored on each account and in `app_data` `_legal`.
 * Draft written by the team: to be reviewed by a lawyer.
 */
export const LEGAL_VERSION = "2026-12-15";

/** The provider of Spark. */
export const PROVIDER = {
  name: "Peoplefirst S.r.l.",
  vat: "03981510120",
  address: "Via Bertolotti 1, 21023 Besozzo (VA)",
  email: "info@tryspark.it",
};

export type LegalSection = { title: string; paragraphs: string[] };
export type LegalDocument = { slug: string; title: string; sections: LegalSection[] };

const provider = `${PROVIDER.name}, P.IVA ${PROVIDER.vat}, con sede in ${PROVIDER.address} ("Spark")`;

export const TERMS: LegalDocument = {
  slug: "termini",
  title: "Condizioni del servizio Spark Free",
  sections: [
    {
      title: "1. Parti e oggetto",
      paragraphs: [
        `Le presenti condizioni regolano l'uso del servizio Spark Free (free.tryspark.it) fornito da ${provider} all'azienda che lo attiva ("Cliente"), tramite la persona che si registra e dichiara di avere il potere di accettarle per conto del Cliente.`,
        "Spark Free permette di caricare i dati retributivi dei dipendenti e di ottenere analisi di trasparenza retributiva (Direttiva UE 2023/970), job grading, benchmark di mercato, fasce retributive e verifica dei minimi contrattuali.",
      ],
    },
    {
      title: "2. Gratuità e durata",
      paragraphs: [
        "Il servizio è gratuito per il periodo comunicato da Spark al momento dell'attivazione. Alla scadenza Spark può proporre un piano a pagamento; in mancanza di accordo l'accesso viene chiuso e i dati sono trattati come previsto al punto 9.",
        "Ciascuna parte può interrompere il servizio in qualsiasi momento con comunicazione via email.",
      ],
    },
    {
      title: "3. Account e sicurezza",
      paragraphs: [
        "L'accesso avviene solo su invito, con password personale e codice inviato via email a ogni accesso. Il Cliente custodisce le credenziali dei propri utenti, decide chi invitare e quali permessi assegnare, e risponde dell'uso fatto con i propri account.",
      ],
    },
    {
      title: "4. Dati caricati dal Cliente",
      paragraphs: [
        "Il Cliente resta titolare dei dati che carica e garantisce di poterli trattare e comunicare a Spark per le finalità del servizio, avendo fornito ai dipendenti l'informativa prevista dal GDPR.",
        "Spark tratta i dati personali per conto del Cliente come responsabile del trattamento, secondo l'Accordo sul trattamento dei dati (DPA), che è parte integrante delle presenti condizioni.",
      ],
    },
    {
      title: "5. Benchmark e dati aggregati",
      paragraphs: [
        "Il Cliente autorizza Spark ad aggregare e anonimizzare i dati caricati per costruire statistiche e benchmark di mercato (ad esempio intervalli retributivi per ruolo, livello, settore e area geografica) da offrire a tutti gli utenti dei propri servizi.",
        "I dati aggregati non contengono nomi né informazioni riferibili a una persona o al Cliente. I dati così anonimizzati non sono più dati personali e restano utilizzabili da Spark anche dopo la fine del servizio.",
      ],
    },
    {
      title: "6. Funzioni di intelligenza artificiale",
      paragraphs: [
        "Alcune funzioni (punteggi di job grading, profili di ruolo, stime di mercato, lettura delle tabelle dei contratti collettivi) usano modelli di intelligenza artificiale. A questi modelli vengono inviati solo titoli dei ruoli, livelli, contratti e i documenti caricati a questo scopo, mai nomi o retribuzioni dei dipendenti.",
        "I risultati sono indicativi e vanno verificati dal Cliente: non costituiscono consulenza legale, giuslavoristica o retributiva.",
      ],
    },
    {
      title: "7. Nome e logo del Cliente",
      paragraphs: [
        "Il Cliente autorizza Spark a mostrare il proprio nome e il proprio logo, a fini commerciali e promozionali, come azienda che utilizza il servizio: ad esempio sul sito web, in presentazioni, materiali di vendita e comunicazioni, anche sui social network. Il logo è riprodotto senza modifiche e senza riferimenti ai dati caricati o ai risultati delle analisi.",
        "L'autorizzazione è gratuita, vale per la durata del servizio e può essere revocata in qualsiasi momento scrivendo a Spark; dopo la revoca Spark smette di usare nome e logo nei nuovi materiali entro 30 giorni.",
      ],
    },
    {
      title: "8. Responsabilità",
      paragraphs: [
        "Il servizio è fornito gratuitamente e così com'è. Spark si impegna a mantenerlo disponibile e sicuro con la diligenza professionale, ma non garantisce l'assenza di interruzioni o errori.",
        "Salvo dolo o colpa grave, Spark non risponde di danni indiretti né delle decisioni prese dal Cliente sulla base delle analisi. Restano a carico del Cliente gli obblighi verso dipendenti e autorità previsti dalla Direttiva UE 2023/970 e dalla normativa di recepimento.",
      ],
    },
    {
      title: "9. Fine del servizio",
      paragraphs: [
        "Alla fine del servizio Spark, su richiesta del Cliente, restituisce i dati in un formato di uso comune e in ogni caso li cancella entro 30 giorni, salvo i dati aggregati e anonimi di cui al punto 5.",
      ],
    },
    {
      title: "10. Modifiche, legge e foro",
      paragraphs: [
        "Spark può aggiornare le presenti condizioni dandone comunicazione al Cliente; le modifiche sostanziali richiedono una nuova accettazione.",
        "Le condizioni sono regolate dalla legge italiana. Per ogni controversia è competente in via esclusiva il foro della sede legale di Spark.",
        `Contatti: ${PROVIDER.email}.`,
      ],
    },
  ],
};

export const DPA: LegalDocument = {
  slug: "dpa",
  title: "Accordo sul trattamento dei dati personali (art. 28 GDPR)",
  sections: [
    {
      title: "1. Parti e ruoli",
      paragraphs: [
        `Il Cliente che attiva Spark Free è titolare del trattamento; ${provider} è responsabile del trattamento. Il presente accordo integra le Condizioni del servizio Spark Free.`,
      ],
    },
    {
      title: "2. Oggetto, natura e finalità",
      paragraphs: [
        "Spark conserva ed elabora i dati caricati dal Cliente al solo scopo di fornire il servizio: analisi di trasparenza e divari retributivi, report e lettere informative, job grading, benchmark, fasce retributive, verifica dei minimi contrattuali.",
        "Il Cliente autorizza inoltre Spark ad anonimizzare e aggregare i dati per i benchmark di mercato, come descritto al punto 5 delle Condizioni.",
      ],
    },
    {
      title: "3. Interessati e categorie di dati",
      paragraphs: [
        "Interessati: dipendenti e collaboratori del Cliente presenti nei file caricati; utenti del Cliente che accedono al servizio.",
        "Dati: nome, cognome, identificativo, sesso, date di assunzione e cessazione, società, centro di costo, qualifica, ruolo, contratto collettivo e livello, orario e percentuale di part-time, voci retributive fisse e variabili, benefit e welfare, valutazioni, grade, famiglia professionale, livello di istruzione, giustificazioni dei divari inserite dal Cliente; per gli utenti nome, email e dati di accesso. Non è previsto il trattamento di categorie particolari di dati (art. 9 GDPR).",
      ],
    },
    {
      title: "4. Durata",
      paragraphs: ["Il trattamento dura quanto il servizio. Alla fine i dati sono restituiti su richiesta e cancellati entro 30 giorni (punto 9 delle Condizioni)."],
    },
    {
      title: "5. Obblighi di Spark",
      paragraphs: [
        "Spark tratta i dati solo su istruzione documentata del Cliente, costituita dalle Condizioni, dal presente accordo e dall'uso delle funzioni del servizio; informa il Cliente se ritiene che un'istruzione violi la normativa.",
        "Le persone autorizzate da Spark ad accedere ai dati (solo per assistenza e manutenzione) sono vincolate alla riservatezza.",
        "Spark assiste il Cliente nel rispondere alle richieste degli interessati (accesso, rettifica, cancellazione) e negli adempimenti degli articoli 32–36 GDPR, per quanto di sua competenza.",
      ],
    },
    {
      title: "6. Misure di sicurezza",
      paragraphs: [
        "Connessioni cifrate (HTTPS); accesso solo su invito con password e codice inviato via email a ogni accesso; permessi per livello assegnati dal Cliente; dati di ciascuna azienda separati e accessibili solo ai suoi utenti, con il controllo applicato dal server a ogni richiesta; database con cifratura a riposo e backup del fornitore; il file retributivo viene letto nel browser e solo i dati salvati raggiungono il server.",
      ],
    },
    {
      title: "7. Sub-responsabili",
      paragraphs: [
        "Il Cliente autorizza Spark ad avvalersi dei seguenti sub-responsabili: Supabase Inc. (database e autenticazione); Vercel Inc. (hosting dell'applicazione); Twilio Inc. – SendGrid (invio delle email di invito e dei codici di accesso); Anthropic PBC (funzioni di intelligenza artificiale: riceve solo titoli dei ruoli, livelli, contratti e i documenti dei contratti collettivi caricati, mai nomi o retribuzioni).",
        "Spark impone ai sub-responsabili obblighi di protezione dei dati equivalenti e informa il Cliente di ogni nuovo sub-responsabile con almeno 15 giorni di anticipo; il Cliente può opporsi interrompendo il servizio.",
      ],
    },
    {
      title: "8. Trasferimenti fuori dallo Spazio economico europeo",
      paragraphs: [
        "Se un sub-responsabile tratta dati fuori dallo SEE, il trasferimento avviene sulla base del EU-U.S. Data Privacy Framework o delle clausole contrattuali standard approvate dalla Commissione europea.",
      ],
    },
    {
      title: "9. Violazioni dei dati",
      paragraphs: ["Spark informa il Cliente senza ingiustificato ritardo, e comunque entro 48 ore da quando ne viene a conoscenza, di ogni violazione dei dati personali, con le informazioni disponibili per la notifica all'autorità."],
    },
    {
      title: "10. Verifiche",
      paragraphs: ["Spark mette a disposizione del Cliente le informazioni necessarie a dimostrare il rispetto del presente accordo e consente verifiche ragionevoli, con preavviso di almeno 30 giorni."],
    },
    {
      title: "11. Contatti",
      paragraphs: [`Per ogni richiesta sul trattamento dei dati: ${PROVIDER.email}.`],
    },
  ],
};

export const LEGAL_DOCUMENTS = [TERMS, DPA];
