// Studi che guidano i suggerimenti di avanzamento e le spiegazioni "Perché questo
// esercizio". Ogni voce è stata controllata su PubMed (titolo, anno, rivista, DOI).
// "note" è una sintesi in parole nostre; "limit" dice cosa lo studio NON dimostra.
export const studies = {
  silbernagel2007: {
    pmid: '17307888', doi: '10.1177/0363546506298279', year: 2007, journal: 'Am J Sports Med',
    title: 'Continued sports activity, using a pain-monitoring model, during rehabilitation in patients with Achilles tendinopathy: a randomized controlled study',
    note: 'Caricare il tendine controllando il dolore (fino a circa 5/10, che deve rientrare entro il giorno dopo) non ha peggiorato gli esiti rispetto allo stop dalle attività.',
    limit: 'Studio su 38 persone con tendinopatia achillea: applicarlo ad altri distretti è una scelta clinica.',
  },
  acsm2009: {
    pmid: '19204579', doi: '10.1249/MSS.0b013e3181915670', year: 2009, journal: 'Med Sci Sports Exerc',
    title: 'American College of Sports Medicine position stand. Progression models in resistance training for healthy adults',
    note: 'Quando si riescono a fare 1-2 ripetizioni in più del previsto, il carico si aumenta del 2-10%. Per chi inizia: 2-3 sedute a settimana.',
    limit: 'Scritto per adulti sani: in riabilitazione la soglia del dolore viene prima.',
  },
  zourdos2016: {
    pmid: '26049792', doi: '10.1519/JSC.0000000000001049', year: 2016, journal: 'J Strength Cond Res',
    title: 'Novel Resistance Training-Specific Rating of Perceived Exertion Scale Measuring Repetitions in Reserve',
    note: 'La fatica percepita, espressa come ripetizioni ancora disponibili, è un modo pratico per regolare il carico seduta per seduta.',
    limit: 'Studiato nello squat di soggetti giovani, non in pazienti.',
  },
  jack2010: {
    pmid: '20163979', doi: '10.1016/j.math.2009.12.004', year: 2010, journal: 'Man Ther',
    title: 'Barriers to treatment adherence in physiotherapy outpatient clinics: a systematic review',
    note: 'Si aderisce meno quando c\'è più dolore durante gli esercizi, poca fiducia in sé, ansia o depressione e poca aderenza nelle settimane precedenti.',
    limit: 'Indica i fattori associati, non prova che ridurre gli esercizi aumenti l\'aderenza.',
  },
  grindem2016: {
    pmid: '27162233', doi: '10.1136/bjsports-2016-096031', year: 2016, journal: 'Br J Sports Med',
    title: 'Simple decision rules can reduce reinjury risk by 84% after ACL reconstruction: the Delaware-Oslo ACL cohort study',
    note: 'Dopo ricostruzione del crociato, ogni mese di attesa fino al nono riduce il rischio di nuovo infortunio; contano anche forza del quadricipite e test simmetrici.',
    limit: 'Studio osservazionale su 106 atleti di sport con cambi di direzione.',
  },
  kyritsis2016: {
    pmid: '27215935', doi: '10.1136/bjsports-2015-095908', year: 2016, journal: 'Br J Sports Med',
    title: 'Likelihood of ACL graft rupture: not meeting six clinical discharge criteria before return to sport is associated with a four times greater risk of rupture',
    note: 'Chi torna allo sport senza aver superato i criteri di forza e di salto ha un rischio di rottura circa quattro volte più alto.',
    limit: 'Solo atleti professionisti maschi.',
  },
  ardern2016: {
    pmid: '27226389', doi: '10.1136/bjsports-2016-096278', year: 2016, journal: 'Br J Sports Med',
    title: '2016 Consensus statement on return to sport from the First World Congress in Sports Physical Therapy, Bern',
    note: 'Il ritorno allo sport è un percorso graduale e una decisione condivisa, che considera fisico, testa e richieste dello sport.',
    limit: 'Consenso di esperti: le prove sui singoli criteri sono poche.',
  },
  beyer2015: {
    pmid: '26018970', doi: '10.1177/0363546515584760', year: 2015, journal: 'Am J Sports Med',
    title: 'Heavy Slow Resistance Versus Eccentric Training as Treatment for Achilles Tendinopathy: A Randomized Controlled Trial',
    note: 'Nella tendinopatia achillea il carico lento e pesante e l\'eccentrico danno entrambi buoni risultati; il primo è stato seguito meglio.',
    limit: 'Tendine d\'Achille, parte media, da più di 3 mesi.',
  },
  rio2015: {
    pmid: '25979840', doi: '10.1136/bjsports-2014-094386', year: 2015, journal: 'Br J Sports Med',
    title: 'Isometric exercise induces analgesia and reduces inhibition in patellar tendinopathy',
    note: 'Nel tendine rotuleo le contrazioni isometriche hanno ridotto subito il dolore per almeno 45 minuti.',
    limit: 'Solo 6 pallavolisti: effetto a breve termine, da verificare sul singolo.',
  },
  dubois2020: {
    pmid: '31377722', doi: '10.1136/bjsports-2019-101253', year: 2020, journal: 'Br J Sports Med',
    title: 'Soft-tissue injuries simply need PEACE and LOVE',
    note: 'Nelle lesioni acute dei tessuti molli: proteggere all\'inizio, poi caricare presto e in modo graduale, con educazione e movimento.',
    limit: 'Editoriale, non una revisione sistematica.',
  },
  vuurberg2018: {
    pmid: '29514819', doi: '10.1136/bjsports-2017-098106', year: 2018, journal: 'Br J Sports Med',
    title: 'Diagnosis, treatment and prevention of ankle sprains: update of an evidence-based clinical guideline',
    note: 'Dopo la distorsione: tutore o nastro insieme a un programma di esercizi, meglio se seguito; per prevenire le recidive aiuta la cavigliera.',
    limit: 'Linea guida sulle distorsioni laterali.',
  },
  foster2018: {
    pmid: '29573872', doi: '10.1016/S0140-6736(18)30489-6', year: 2018, journal: 'Lancet',
    title: 'Prevention and treatment of low back pain: evidence, challenges, and promising directions',
    note: 'Nel mal di schiena le cure di prima scelta sono educazione, ripresa delle attività ed esercizio; il riposo va evitato.',
    limit: 'Indica il tipo di approccio, non il singolo esercizio.',
  },
  kelley2013: {
    pmid: '23636125', doi: '10.2519/jospt.2013.0302', year: 2013, journal: 'J Orthop Sports Phys Ther',
    title: 'Shoulder pain and mobility deficits: adhesive capsulitis',
    note: 'Linea guida per la spalla rigida: l\'intensità di mobilità e stretching si regola su quanto è irritabile la spalla.',
    limit: 'Linea guida del 2013.',
  },
  lauersen2014: {
    pmid: '24100287', doi: '10.1136/bjsports-2013-092538', year: 2014, journal: 'Br J Sports Med',
    title: 'The effectiveness of exercise interventions to prevent sports injuries: a systematic review and meta-analysis of randomised controlled trials',
    note: 'Rinforzo ed equilibrio riducono gli infortuni sportivi; lo stretching da solo no.',
    limit: 'Riguarda la prevenzione, non la cura.',
  },
  vandyk2019: {
    pmid: '30808663', doi: '10.1136/bjsports-2018-100045', year: 2019, journal: 'Br J Sports Med',
    title: 'Including the Nordic hamstring exercise in injury prevention programmes halves the rate of hamstring injuries: a systematic review and meta-analysis of 8459 athletes',
    note: 'I programmi che includono il Nordic dimezzano circa gli infortuni agli ischiocrurali.',
    limit: 'Atleti, in prevenzione.',
  },
  thorborg2017: {
    pmid: '28087568', doi: '10.1136/bjsports-2016-097066', year: 2017, journal: 'Br J Sports Med',
    title: 'Effect of specific exercise-based football injury prevention programmes on the overall injury rate in football: a systematic review and meta-analysis of the FIFA 11 and 11+ programmes',
    note: 'Il programma FIFA 11+ riduce gli infortuni nel calcio di circa un terzo.',
    limit: 'Calcio amatoriale e giovanile.',
  },
  soligard2016: {
    pmid: '27535989', doi: '10.1136/bjsports-2016-096581', year: 2016, journal: 'Br J Sports Med',
    title: 'How much is too much? (Part 1) International Olympic Committee consensus statement on load in sport and risk of injury',
    note: 'Gli aumenti rapidi del carico di allenamento aumentano il rischio di infortunio: si sale gradualmente e si controlla come risponde la persona.',
    limit: 'Consenso su atleti di alto livello.',
  },
};

export const studyUrl = (s) => `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/`;
