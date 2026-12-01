# Widget iPhone del sito (Scriptable)

Script: `Ruggieri Fisio.js`. Parla direttamente col database del sito con il tuo account di staff, senza passare dal Mac.

## Installazione (una volta)

1. Su iPhone installa l'app gratuita **Scriptable**.
2. Crea un nuovo script in Scriptable, chiamalo `Ruggieri Fisio`, e incolla tutto il contenuto di `Ruggieri Fisio.js`
   (oppure copia il file nella cartella iCloud di Scriptable).
3. Lancia lo script dall'app: ti chiede email e password dell'area riservata. La password non viene salvata,
   resta nel Portachiavi solo il token di accesso rinnovabile.
4. Home → tieni premuto → **+** → Scriptable → scegli la misura → tocca il widget → Script: `Ruggieri Fisio`.

## Cosa mostra

- Piccolo: sedute di oggi, prossima seduta, richieste e messaggi.
- Medio: elenco di oggi più richieste, messaggi, contatti.
- Grande: in più le richieste da confermare e i pazienti a cui mancano sedute questa settimana.
- Schermata Blocco: versione compatta (rettangolare).

Toccando il widget si apre lo script: confermi o rifiuti le richieste, chiudi un orario, apri il sito.

## Privacy e sicurezza

- Nel widget i nomi sono abbreviati ("Paola O."). Per i nomi interi metti `NOMI_COMPLETI = true` in cima al file.
- Nessuna chiave segreta nel file: la chiave `sb_publishable_…` è quella pubblica che il sito carica già nel browser.
- Valgono gli stessi permessi del sito (RLS): chi non è staff non vede nulla.
- Conferma e rifiuto di una richiesta mandano l'email al paziente, come sul sito (non per chi ha le email disattivate).
  Lo script lo scrive nella finestra di conferma. Non c'è l'annullamento di sedute di proposito.

## Se non funziona

- «Tocca per accedere»: apri lo script e rientra con email e password.
- «Dati non disponibili»: manca la rete o il sito non risponde, riprova tra poco.
- Per togliere l'accesso dal telefono: voce «Esci da questo telefono» nello script.
