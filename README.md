# Pathfinding API – modelli di ricerca del percorso su griglia (crowd-sourcing)

Progetto per l'esame di **Programmazione Avanzata A.A. 2025/2026**.
Stack: **Node.js + Express**, **Sequelize**, **PostgreSQL**, [`astar-typescript`](https://www.npmjs.com/package/astar-typescript), **TypeScript**, **Jest**, **Docker Compose**, **Postman/Newman**.

## 1. Obiettivo del progetto
Un back-end che permette a utenti autenticati (JWT **RS256**) di:
- creare **modelli**: griglie di 0 (libero) e 1 (ostacolo) con le opzioni di `astar-typescript`;
- **aggiornare** le celle in modalità *crowd-sourcing*: se chi chiede è il proprietario la modifica è immediata, altrimenti la richiesta resta *pending* finché il proprietario non la approva o la rifiuta;
- **eseguire** un modello (algoritmo A\*) da un punto di partenza a uno di arrivo, ottenendo percorso, costo del percorso e tempo di esecuzione.

Ogni operazione costa **token** (credito salvato nel database); gli admin possono ricaricare il credito.

| Operazione | Costo |
|---|---|
| Creazione modello | 0.025 × numero di celle |
| Esecuzione modello | 0.025 × numero di celle (come la creazione) |
| Aggiornamento | 0.35 × numero di celle da modificare (pagato da chi fa la richiesta) |

Credito insufficiente → `402 Payment Required`. Credito esaurito (≤ 0) → **ogni** richiesta dell'utente risponde `401 Unauthorized` (gli **admin** sono esclusi, così possono sempre ricaricare).

## 2. Progettazione

### 2.1 Architettura a strati
```mermaid
flowchart LR
  C[Client / Postman] --> A[authenticate<br/>JWT RS256 + credito]
  A --> AD[isAdmin<br/>solo rotte admin]
  AD --> R[Rotte Express]
  R --> CT[Controller]
  CT --> S[Service<br/>logica + transazioni]
  S --> M[(Modelli Sequelize<br/>PostgreSQL)]
  S --> P[Adapter A*<br/>astar-typescript]
  A -. errore .-> E[errorHandler]
  S -. errore .-> E
  E --> C
```

### 2.2 Diagramma dei casi d'uso
```mermaid
flowchart LR
  U([Utente autenticato])
  O([Proprietario del modello])
  AD([Admin])
  U --> UC1(Creare un modello)
  U --> UC2(Vedere i propri modelli)
  U --> UC3(Richiedere l'aggiornamento di celle)
  U --> UC4(Eseguire un modello)
  U --> UC5(Vedere lo stato pending di un modello)
  U --> UC6(Vedere lo storico degli aggiornamenti)
  O --> UC7(Vedere le richieste pending sui propri modelli)
  O --> UC8(Approvare o rifiutare richieste, anche in bulk)
  AD --> UC9(Ricaricare il credito di un utente)
  O -.è un.-> U
  AD -.è un.-> U
```

### 2.3 Diagrammi delle sequenze

**Creazione di un modello**
```mermaid
sequenceDiagram
  actor U as Utente
  participant MW as authenticate
  participant C as Controller
  participant S as modelService
  participant DB as PostgreSQL
  U->>MW: POST /models + JWT
  MW->>DB: carica utente (verifica credito > 0)
  MW->>C: req.user
  C->>S: createModel(user, body)
  S->>S: valida griglia e opzioni
  S->>DB: BEGIN
  S->>DB: scala 0.025 × celle (lock sulla riga utente)
  alt credito insufficiente
    S-->>U: 402 (rollback)
  else ok
    S->>DB: INSERT modello (uuid)
    S->>DB: COMMIT
    S-->>U: 201 + modello + credito residuo
  end
```

**Aggiornamento da parte di un utente NON proprietario, poi approvazione**
```mermaid
sequenceDiagram
  actor B as Bob (non proprietario)
  actor A as Alice (proprietaria)
  participant API as API
  participant DB as PostgreSQL
  B->>API: POST /models/:id/updates {cells}
  API->>DB: addebita 0.35 × celle a Bob
  API->>DB: INSERT richieste (status = pending)
  API-->>B: 201 status pending
  A->>API: GET /updates/pending
  API-->>A: richieste sui suoi modelli
  A->>API: POST /updates/decide {approve:[..], reject:[..]}
  API->>API: controlla che Alice sia la proprietaria
  API->>DB: BEGIN
  API->>DB: applica le celle approvate, versione + 1
  API->>DB: status = accepted / rejected
  API->>DB: COMMIT
  API-->>A: 200
```

**Esecuzione di un modello**
```mermaid
sequenceDiagram
  actor U as Utente
  participant S as modelService
  participant AD as Adapter A*
  participant DB as PostgreSQL
  U->>S: POST /models/:id/execute {start, goal}
  S->>S: valida punti (dentro la griglia, non su ostacoli)
  S->>DB: addebita 0.025 × celle
  S->>AD: runAStar(grid, start, goal, options)
  AD-->>S: path, pathCost, timeMs
  S-->>U: 200 JSON
```

### 2.4 Modello dei dati
```mermaid
erDiagram
  USERS ||--o{ MODELS : "possiede (ownerId)"
  USERS ||--o{ UPDATE_REQUESTS : "richiede (requesterId)"
  MODELS ||--o{ UPDATE_REQUESTS : "ha (modelId)"
  USERS { int id PK
          string email UK
          string role "user | admin"
          decimal credit }
  MODELS { uuid id PK
           int ownerId FK
           string name
           jsonb grid "matrice 0/1"
           int version
           jsonb options "opzioni astar" }
  UPDATE_REQUESTS { int id PK
                    uuid modelId FK
                    int requesterId FK
                    int x
                    int y
                    int value "0 | 1"
                    string status "pending | accepted | rejected"
                    datetime createdAt
                    datetime updatedAt }
```
Una riga di `update_requests` corrisponde a **una cella**: così si può approvare o rifiutare cella per cella (bulk).
La `version` del modello sale di 1 ogni volta che almeno un aggiornamento viene applicato.

### 2.5 Design pattern usati

| Pattern | Dove | Perché |
|---|---|---|
| **Singleton** | `src/db.ts` | Esiste una sola connessione Sequelize condivisa da tutta l'app (un modulo Node viene caricato una volta sola). |
| **Chain of Responsibility** | middleware Express: `authenticate` → `isAdmin` → rotta → `notFound` → `errorHandler` | Ogni middleware fa una cosa sola e passa al successivo (`next()`) o interrompe la catena con un errore. Autenticazione e gestione errori non sono ripetute nei controller. |
| **Factory** | `ErrorFactory` in `src/utils/HttpError.ts` | Un unico punto crea gli errori HTTP (`ErrorFactory.notFound(...)`): il codice è leggibile e i codici di stato non sono sparsi. |
| **Adapter** | `src/utils/pathfinding.ts` | Isola `astar-typescript`: il resto dell'app usa `runAStar()` e riceve un formato proprio (path, costo, tempo). Cambiare libreria vuol dire toccare un solo file. |
| **Service layer / MVC** | `controllers/` + `services/` + `models/` | I controller leggono la richiesta e rispondono, i service contengono la logica, i modelli descrivono i dati. Più facile da testare e da leggere. |
| **Unit of Work (transazioni)** | `sequelize.transaction(...)` nei service | Addebito e modifica avvengono insieme o non avvengono: nessun credito scalato se l'operazione fallisce. I **lock** (`SELECT ... FOR UPDATE`) su utente, modello e richieste evitano doppi addebiti e aggiornamenti persi quando arrivano richieste simultanee. |

## 3. Struttura del progetto
```
src/
  server.ts            avvio (sync del DB + listen)
  app.ts               rotte e catena di middleware
  db.ts                connessione Sequelize (Singleton)
  seed.ts              dati demo + stampa dei JWT
  models/index.ts      User, GridModel, UpdateRequest + relazioni
  middleware/          auth.ts (JWT, credito, admin) · errorHandler.ts
  controllers/         adattano HTTP ↔ service
  services/            creditService · modelService · updateService
  utils/               validators · costs · pathfinding (Adapter) · HttpError (Factory) · signToken (solo seed e test)
tests/                 test Jest senza database (npm test)
tests-db/              test Jest con un vero Postgres (npm run test:db)
postman/               collection + environment per Postman / Newman
Dockerfile · docker-compose.yml · .env.example
```

## 4. Come avviare il progetto

### 4.1 Con Docker Compose (consigliato)
```bash
git clone <url-del-repo> && cd pathfinding-api
cp .env.example .env          # chiavi RS256 di DEMO già incluse
docker compose up --build
```
Il container `api` aspetta che Postgres sia pronto, esegue il **seed** (ricrea le tabelle e inserisce i dati demo) e avvia il server su **http://localhost:3000**. I JWT degli utenti demo sono stampati nei log (`docker compose logs api`).

> Il seed inserisce i dati demo **solo se il database è vuoto**. Per cancellare tutto e ricrearli: `npm run seed:reset` (o `docker compose down -v` e poi `up`).

### 4.2 Senza Docker
Serve un PostgreSQL attivo con un database `pathfinding` (credenziali in `.env`).
```bash
npm install
cp .env.example .env
npm run seed      # tabelle + dati demo + JWT (se il database è vuoto; per rifarli: npm run seed:reset)
npm run dev       # oppure: npm run build && npm start
```

### 4.3 Chiavi RS256
Nel file `.env` ci sono `PRIVATE_KEY` e `PUBLIC_KEY` (con i `\n` scritti come testo). Il **server usa solo la chiave pubblica** per controllare i token; la chiave privata serve solo per firmarli (seed e test). Le chiavi incluse in `.env.example` sono **solo per demo**. Per generarne di nuove:
```bash
openssl genrsa -out private.pem 2048 && openssl rsa -in private.pem -pubout -out public.pem
```
Il JWT contiene **solo** `sub` (id utente, come stringa, secondo lo standard), `email` e `role` (più `iat`/`exp`), mai il payload delle richieste. Si può generare anche con [jwt.io](https://jwt.io) scegliendo RS256 e incollando la chiave privata.

### 4.4 Dati demo (seed)
| Utente | Ruolo | Credito | Note |
|---|---|---|---|
| admin@example.com | admin | 100 | può ricaricare |
| alice@example.com | user | 100 | proprietaria di "Magazzino" e "Quartiere" |
| bob@example.com | user | 100 | proprietario di "Parco" |
| nocredit@example.com | user | 0 | ogni richiesta → 401 |
| poor@example.com | user | 0.1 | per provare il 402 |

3 modelli diversi (opzioni diverse), ciascuno alla **versione 2** (creato + un aggiornamento accettato), più una richiesta di Bob *pending* su un modello di Alice.

## 5. API
Tutte le rotte richiedono `Authorization: Bearer <JWT>`.

| Metodo | Rotta | Descrizione |
|---|---|---|
| POST | `/models` | Crea un modello |
| GET | `/models` | Modelli dell'utente |
| GET | `/models/:id/status` | Il modello ha richieste pending? |
| GET | `/models/:id/updates?from=&to=&status=` | Storico aggiornamenti (accepted / rejected) |
| POST | `/models/:id/updates` | Richiede l'aggiornamento di una o più celle |
| POST | `/models/:id/execute` | Esegue A\* |
| GET | `/updates/pending` | Pending sui modelli dell'utente |
| POST | `/updates/decide` | Approva / rifiuta (anche bulk), solo il proprietario |
| POST | `/admin/recharge` | Ricarica credito (solo admin) |

**Creazione** – il body segue l'interfaccia di `astar-typescript` (tutte le opzioni sono facoltative):
```json
{
  "name": "Magazzino",
  "grid": [[0,0,0],[0,1,0],[0,0,0]],
  "diagonalAllowed": false,
  "heuristic": "Octile",
  "weight": 1,
  "includeStartNode": true,
  "includeEndNode": true,
  "allowPathAsCloseAsPossible": false
}
```
Validazioni: nome non vuoto (max 100 caratteri), griglia rettangolare da 1×1 a 50×50, solo 0/1, euristica tra `Manhattan | Euclidean | Chebyshev | Octile`, `weight` in (0, 10].

> **Diagonali:** `diagonalAllowed` vale `false` di default. La libreria `astar-typescript` calcola male il costo dei passi quando le diagonali sono attive (può restituire un percorso non ottimale), quindi con `diagonalAllowed: true` la risposta di `execute` contiene un campo `warning`.

**Aggiornamento** `{"cells":[{"x":1,"y":0,"value":1}]}` – il valore deve essere diverso da quello attuale, niente celle duplicate o fuori griglia.

**Decisione (bulk)** `{"approve":[1,2],"reject":[3]}`

**Esecuzione** `{"start":{"x":0,"y":0},"goal":{"x":2,"y":2}}` →
```json
{ "found": true, "reachedGoal": true, "path": [{"x":0,"y":0}, "..."],
  "pathCost": 4, "timeMs": 0.4, "tokensCharged": 0.225, "remainingCredit": 99.775 }
```
`pathCost` è il costo del percorso ottimo sul grafo (1 per passo dritto, √2 per passo in diagonale se le diagonali sono attive); `timeMs` il tempo di esecuzione di A\*.

**Filtri storico**: `from` (data inizio), `to` (data fine), entrambe, nessuna; `status=accepted|rejected`. Le date sono ISO 8601 (`2026-12-31` oppure `2026-12-31T10:30:00Z`) e si riferiscono alla data di modifica; una `to` senza ora vale fino a fine giornata; `from` dopo `to` dà 400. Le liste accettano `?limit=` (1-500, default 100) e `?offset=`.

**Gestione errori**: i service sollevano eccezioni (`ErrorFactory.*`) e il middleware `errorHandler` le trasforma in `{ "error": "..." }` con il codice giusto: 400 validazione · 401 token/credito · 402 credito insufficiente · 403 non autorizzato · 404 non trovato · 409 richiesta già decisa · 413 body troppo grande · 500 errore imprevisto (senza dettagli interni). Anche il JSON scritto male dà 400.

## 6. Test

### Jest

**Test senza database** (veloci, non serve Postgres):
```bash
npm test
```
43 test: validazione (griglia, nome, celle, id, date, paginazione, opzioni), costi, A\* (percorso, nessun percorso, diagonali, opzioni), middleware di autenticazione (token mancante, chiave o algoritmo sbagliati, `alg: none`, token scaduto, senza `sub`, credito 0 → 401, admin con credito 0 che passa, rotta admin → 403, il JWT contiene solo metadati) e gestione errori (404, JSON rotto → 400, body troppo grande → 413, errore imprevisto → 500 senza dettagli).

**Test con un vero Postgres** (usano un database separato `pathfinding_test`):
```bash
# una volta sola: crea il database di test
docker compose exec db createdb -U postgres pathfinding_test     # con Docker
# oppure: createdb -U postgres pathfinding_test                  # senza Docker
npm run test:db
```
15 test: creazione e costi, 402 senza modifiche, esecuzione A\*, aggiornamento diretto e con approvazione, rifiuto, doppia decisione → 409, filtri sulle date, ricarica admin, e **richieste simultanee** (aggiornamenti in parallelo senza perdite, approva+rifiuta insieme, esecuzioni parallele che non spendono più del credito, ricariche ed esecuzioni insieme).

### Postman / Newman (test end-to-end)
Nella cartella `postman/` ci sono la collection (45 richieste, 72 asserzioni) e l'environment con i token di demo.
1. `npm run seed` (oppure `docker compose up`) per avere il database appena inizializzato;
2. Con **Postman**: importare i due file JSON, scegliere l'environment *Pathfinding local* ed eseguire la collection con il *Runner*;
3. Con **Newman**:
```bash
npm i -g newman
npm run postman
```
La collection copre: autenticazione (401), creazione e validazioni (400/402), aggiornamento diretto e con approvazione, bulk approve/reject, stato pending, storico con filtri, esecuzione A\*, ricarica admin. Va eseguita su un database appena seedato (`npm run seed:reset`) e in ordine.

## 7. Scelte e limiti
- Il costo di una richiesta di aggiornamento **non** viene rimborsato se il proprietario la rifiuta (la traccia non dice nulla).
- Chiunque sia autenticato può leggere stato e storico di un modello e **eseguirlo** (è un sistema di crowd-sourcing); solo il proprietario decide sugli aggiornamenti.
- Se due richieste pending riguardano la stessa cella, vince l'ultima approvata. La versione del modello sale solo se almeno una cella cambia davvero.
- Un'esecuzione addebita i token e calcola il percorso nella stessa transazione: se A\* va in errore, i token tornano all'utente.
- Le opzioni di `astar-typescript` sono salvate in una colonna JSONB (`options`).
- Le chiavi in `.env.example` sono **solo per demo**; il token del file Postman dura 365 giorni. In un progetto vero si rigenerano le chiavi e non si pubblicano.
- Non ci sono migrazioni: le tabelle si creano con `sequelize.sync()`. Se cambi i modelli su un database esistente, ricrealo con `npm run seed:reset`.
