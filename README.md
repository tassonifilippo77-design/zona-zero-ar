# Zona Zero AR

Sparatutto multigiocatore in realtà aumentata, dal vivo. Ogni giocatore usa il telefono come arma:
la fotocamera mostra il mondo reale, sopra c'è l'HUD (arma, mirino, munizioni, vita, scudo, abilità).
Un'AI sul telefono riconosce le persone inquadrate; il **volto** (o, se sei di spalle, il colore della maglia)
dice **chi** hai colpito. Tutto gira sul telefono: nessuna foto viene inviata, tra i telefoni viaggia solo
un'impronta numerica del volto.

Funziona nel browser: niente app store. Si installa anche sulla schermata home.

## Come si gioca
1. Un giocatore apre il gioco e tocca **Crea partita**: riceve un codice di 4 caratteri.
2. Gli altri inseriscono il codice e toccano **Unisciti**, oppure aprono il link di invito.
3. Ognuno sceglie squadra, ruolo e arma, poi fa la **scansione di viso e maglia** (un selfie) e tocca **Pronto**.
4. L'host avvia la partita. Inquadra un avversario e spara: colpisci solo se il mirino è sulla persona.

Consigli: buona luce, telefono in orizzontale. Maglie di colori diversi aiutano quando qualcuno è di spalle.
Gioca in spazi aperti e sicuri, e guarda dove cammini.

## Contenuti
- **Modalità**: Deathmatch a squadre, Tutti contro tutti, Ultima squadra in piedi (senza rinascita).
- **Armi**: fucile d'assalto, mitraglietta, cecchino (con mirino ottico), fucile a pompa, pistola.
  Dispersione, rinculo, colpi alla testa, ricarica e zoom di mira diversi per ciascuna.
- **Ruoli**: Bastione, Medico, Spettro, Radar. Ognuno ha una passiva, un'abilità tattica con
  ricarica e un'ultimate che si carica facendo danni.
- **Killstreak**: 3 uccisioni ricarica lo scudo, 5 chiama un bombardamento, 7 lancia un impulso EMP.
- **Vita e scudo**: lo scudo assorbe per primo, la vita si rigenera dopo qualche secondo senza danni.
- **Danni subiti**: vignettatura rossa, scossa dello schermo, vibrazione, battito cardiaco a vita bassa.
- **Poligono di tiro**: allenamento da soli, ogni persona inquadrata è un bersaglio.

## Pubblicarlo (serve HTTPS, altrimenti la fotocamera non si apre)
Il gioco è fatto di soli file statici nella cartella `public/`. Con GitHub:
1. Carica il repository su GitHub.
2. In **Settings → Pages**, alla voce *Source* scegli **GitHub Actions**.
3. A ogni push su `main` il workflow `.github/workflows/pages.yml` pubblica il sito su
   `https://<utente>.github.io/<repository>/`.

Va bene anche qualsiasi altro hosting statico (Netlify, Cloudflare Pages, Vercel): pubblica la cartella `public/`.

## Sviluppo locale
```bash
npm install
npm run dev
```
Poi apri `http://localhost:8080/?peer=localhost:9000`. Il parametro `peer` usa un server PeerJS locale
invece di quello pubblico. Aggiungi `&debug` per avere `window.zz` nella console.
Da computer: Spazio spara, A mira, R ricarica, Q tattica, E ultimate.

## Come funziona
- `public/js/net.js`: connessione tra i telefoni con PeerJS (WebRTC). Il telefono che crea la partita fa da host.
- `public/js/host.js`: logica ufficiale della partita, sul telefono host (danni, uccisioni, punteggi, abilità, killstreak).
- `public/js/vision.js`: rilevamento persone con MediaPipe (modello EfficientDet Lite, gira sul telefono) e firma colore della maglia.
- `public/js/face.js`: riconoscimento dei volti con face-api (impronta di 128 numeri per giocatore).
- `public/js/game.js`: schermata di gioco, fotocamera, sparo, HUD ed effetti.
- `public/js/config.js`: tutti i numeri di bilanciamento (armi, ruoli, soglie di riconoscimento).

## Limiti noti
- Il volto si riconosce solo se è visibile e abbastanza vicino (indicativamente entro 5–8 m).
  Più lontano o di spalle conta il colore della maglia; con maglie simili può non capire chi è.
  Se resta un solo nemico vivo, il colpo va comunque a lui.
- Le persone molto lontane (oltre circa 15–20 m) appaiono piccole e l'AI può non vederle.
- Su iPhone il browser non vibra e non va a schermo intero: per lo schermo intero aggiungi il gioco alla Home.
- La connessione usa il server pubblico gratuito di PeerJS per far trovare i telefoni tra loro;
  poi i dati viaggiano direttamente tra i dispositivi.
