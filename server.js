/* ============================================================
   Gestione Contratti di Affitto - Backend MySQL
   ============================================================
   Server Node.js/Express che:
   1. serve i file statici dell'app (index.html, app.js, ...);
   2. espone POST /api/query: un unico endpoint "semi-REST"
      usato da db-client.js (sostituto lato browser del vecchio
      client Supabase). Ogni richiesta viene tradotta in SQL
      parametrizzato eseguito su MySQL (solo le 7 tabelle
      dell'app, colonne validate contro information_schema).

   Avvio:  npm install   poi   npm start
   Configurazione connessione: file .env (vedi .env.example)
   Schema database: importa schema.sql in MySQL.
   ============================================================ */

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const mysql = require('mysql2/promise');
// Il file .env viene letto dalla cartella dello script (__dirname), non dalla
// cartella di lavoro corrente: il server funziona cosi' anche se avviato da
// una posizione diversa (scorciatoia, altro terminale, npm start con path
// assoluto, unita' di rete).
require('dotenv').config({ path: path.join(__dirname, '.env') });

const PORT = parseInt(process.env.PORT || '3000', 10);
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10);
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || 'root';
const DB_NAME = (process.env.DB_NAME || 'gestione_contratti_affitto').replace(/`/g, '');

// ------------------------------------------------------------------
// File con il PID del server (serve a "Ferma Gestione Contratti.cmd")
// ------------------------------------------------------------------
// L'arresto non puo' cercare il server per riga di comando: su diversi PC
// Windows (questo compreso) Win32_Process restituisce CommandLine VUOTA,
// quindi il vecchio filtro "*server.js*" non trovava nessun processo e lo
// script stampava "Fatto" lasciando il server attivo. All'avvio il server
// scrive percio' il proprio PID in questo file, che lo script di arresto
// legge per chiudere esattamente quel processo. Il percorso e' lo stesso
// calcolato da "Ferma Gestione Contratti.cmd": fuori dalla cartella
// dell'app, perche' in C:\Program Files l'utente non puo' scrivere.
const PID_FILE = path.join(
  process.env.LOCALAPPDATA || process.env.TEMP || os.tmpdir(),
  'Gestione Contratti Affitto',
  'server.pid'
);
let pidFileScritto = false;

// Token casuale, nuovo a ogni avvio: e' la chiave che "Ferma Gestione
// Contratti.cmd" usa per chiedere al server di chiudersi da solo
// (POST /api/shutdown). Senza token la richiesta viene rifiutata, cosi' una
// pagina web qualsiasi non puo' spegnere l'app.
const TOKEN_ARRESTO = crypto.randomBytes(16).toString('hex');

function scriviPidFile() {
  try {
    fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
    // Contenuto: "<pid> <token>"
    fs.writeFileSync(PID_FILE, process.pid + ' ' + TOKEN_ARRESTO, 'utf8');
    pidFileScritto = true;
    console.log('PID del server (' + process.pid + ') scritto in ' + PID_FILE);
  } catch (e) {
    console.warn('ATTENZIONE: impossibile scrivere il PID in ' + PID_FILE +
      ' (' + (e.message || e) + '). L\'arresto usera\' altri sistemi.');
  }
}

function rimuoviPidFile() {
  if (!pidFileScritto) return;
  try {
    // Si toglie il file solo se contiene ancora il PID di questo processo:
    // se nel frattempo e' stato scritto da un'altra istanza, resta valido.
    if (fs.readFileSync(PID_FILE, 'utf8').trim().split(/\s+/)[0] === String(process.pid)) {
      fs.unlinkSync(PID_FILE);
    }
  } catch (e) { /* file gia' rimosso o non accessibile: niente da fare */ }
}

// Tabelle gestite dall'app (whitelist: nessuna altra tabella e' raggiungibile)
const TABLES = new Set([
  'anagrafica_persona',
  'immobili',
  'contratti',
  'scadenze',
  'canoni_annuali',
  'contratto_locatori',
  'contratto_conduttori',
  'contratto_immobili',
  'deleghe',
  'marchi',
  'promemoria',
  'verifiche_antiriciclaggio',
  'servizi_firma'
]);

// Pool di connessioni verso il database dell'app.
// dateStrings: DATE/DATETIME/TIMESTAMP tornano come stringhe (le date
//   'YYYY-MM-DD' vengono confrontate come stringhe dal frontend);
// decimalNumbers: i DECIMAL tornano come numeri, non stringhe.
const pool = mysql.createPool({
  host: DB_HOST,
  port: DB_PORT,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 5,
  charset: 'utf8mb4',
  dateStrings: true,
  decimalNumbers: true
});

// ------------------------------------------------------------------
// Cache delle colonne reali per tabella (da information_schema)
// ------------------------------------------------------------------
let meta = null; // { nomeTabella: [nomiColonne] }
let metaPromise = null;

async function loadMeta() {
  if (meta) return meta;
  if (!metaPromise) {
    metaPromise = (async () => {
      const [rows] = await pool.query(
        'SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.columns WHERE TABLE_SCHEMA = ?',
        [DB_NAME]
      );
      const m = {};
      rows.forEach((r) => {
        (m[r.TABLE_NAME] = m[r.TABLE_NAME] || []).push(r.COLUMN_NAME);
      });
      meta = m;
      return meta;
    })();
  }
  return metaPromise;
}

// ------------------------------------------------------------------
// Migrazioni leggere: colonne aggiunte dopo la prima versione dello schema
// ------------------------------------------------------------------
// I database gia' in uso non vengono ricreati da schema.sql (che fa DROP):
// le colonne nuove vengono aggiunte automaticamente all'avvio, se mancano.
// La cache delle colonne (meta) viene svuotata dopo un ALTER, cosi' il
// controllo dei nomi di colonna in /api/query vede subito la novita'.
const COLONNE_AGGIUNTE = [
  ['canoni_annuali', 'a_carico_di', "VARCHAR(20) NOT NULL DEFAULT '50'"],
  ['deleghe', 'data_scadenza_delega_unica', 'DATE NULL'],
  ['deleghe', 'data_scadenza_fatture_corrispettivi', 'DATE NULL'],
  ['deleghe', 'data_scadenza_cassetto_fiscale', 'DATE NULL'],
  ['marchi', 'numero_identificativo', 'VARCHAR(100) NULL'],
  ['marchi', 'cognome', 'VARCHAR(255) NULL'],
  ['marchi', 'nome', 'VARCHAR(255) NULL'],
  ['marchi', 'ragione_sociale', 'VARCHAR(255) NULL'],
  ['marchi', 'codice_fiscale', 'VARCHAR(16) NULL'],
  ['verifiche_antiriciclaggio', 'note', 'TEXT NULL']
];

// Colonne cambiate dopo la prima versione (devono restare compatibili con i
// dati gia' presenti): la modifica viene applicata solo se serve.
const COLONNE_MODIFICATE = [
  // 'denominazione' era obbligatoria nella prima versione della tabella:
  // ora i marchi usano numero identificativo e soggetto, quindi la colonna
  // resta solo per i dati preesistenti e non deve piu' bloccare gli insert.
  ['marchi', 'denominazione', 'VARCHAR(255) NULL']
];

// Colonne che devono essere TEXT: contengono piu' valori, uno per riga (es. le
// ragioni sociali dell'ADE, che possono essere piu' d'una).
const COLONNE_TESTO = [
  ['servizi_firma', 'ade_ragione_sociale'],
  ['servizi_firma', 'ade_pin_ragione_sociale']
];

// Tabelle introdotte dopo la prima versione dello schema: vengono create
// automaticamente all'avvio, cosi' un database gia' in uso non deve essere
// reinizializzato con schema.sql (che fa DROP di tutto).
const TABELLE_AGGIUNTE = [
  {
    nome: 'contratto_immobili',
    sql: 'CREATE TABLE IF NOT EXISTS `contratto_immobili` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `contratto_id` BIGINT UNSIGNED NULL,' +
      '  `immobile_id` BIGINT UNSIGNED NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`),' +
      '  CONSTRAINT `fk_contratto_immobili_contratto` FOREIGN KEY (`contratto_id`) REFERENCES `contratti` (`id`) ON DELETE CASCADE,' +
      '  CONSTRAINT `fk_contratto_immobili_immobile` FOREIGN KEY (`immobile_id`) REFERENCES `immobili` (`id`) ON DELETE CASCADE' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  },
  {
    nome: 'deleghe',
    sql: 'CREATE TABLE IF NOT EXISTS `deleghe` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `cognome` VARCHAR(255) NULL,' +
      '  `nome` VARCHAR(255) NULL,' +
      '  `ragione_sociale` VARCHAR(255) NULL,' +
      '  `codice_fiscale` VARCHAR(16) NULL,' +
      '  `data_scadenza_delega_unica` DATE NULL,' +
      '  `data_scadenza_fatture_corrispettivi` DATE NULL,' +
      '  `data_scadenza_cassetto_fiscale` DATE NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`)' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  },
  {
    nome: 'marchi',
    sql: 'CREATE TABLE IF NOT EXISTS `marchi` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `numero_identificativo` VARCHAR(100) NULL,' +
      '  `cognome` VARCHAR(255) NULL,' +
      '  `nome` VARCHAR(255) NULL,' +
      '  `ragione_sociale` VARCHAR(255) NULL,' +
      '  `codice_fiscale` VARCHAR(16) NULL,' +
      '  `data_scadenza` DATE NULL,' +
      '  `note` TEXT NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`)' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  },
  {
    nome: 'promemoria',
    sql: 'CREATE TABLE IF NOT EXISTS `promemoria` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `descrizione` VARCHAR(255) NOT NULL,' +
      '  `data_scadenza` DATE NULL,' +
      '  `fatto` TINYINT(1) NOT NULL DEFAULT 0,' +
      '  `note` TEXT NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`)' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  },
  {
    // Firma digitale - ADE - SPID - CIE - Tessera Sanitaria.
    // Password e PIN sono di testo (non numerici): i PIN possono essere
    // alfanumerici e iniziano spesso con lo 0.
    nome: 'servizi_firma',
    sql: 'CREATE TABLE IF NOT EXISTS `servizi_firma` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `cognome` VARCHAR(255) NULL,' +
      '  `nome` VARCHAR(255) NULL,' +
      '  `codice_fiscale` VARCHAR(16) NULL,' +
      '  `firma_data_scadenza` DATE NULL,' +
      '  `firma_data_restituzione` DATE NULL,' +
      '  `firma_remota` TINYINT(1) NOT NULL DEFAULT 0,' +
      '  `firma_note` TEXT NULL,' +
      '  `ade_password_iniziale` VARCHAR(255) NULL,' +
      '  `ade_codice_fiscale` VARCHAR(16) NULL,' +
      '  `ade_password` VARCHAR(255) NULL,' +
      '  `ade_pin` VARCHAR(255) NULL,' +
      '  `ade_dismesso` TINYINT(1) NOT NULL DEFAULT 0,' +
      '  `ade_ragione_sociale` TEXT NULL,' +
      '  `ade_pin_ragione_sociale` TEXT NULL,' +
      '  `ade_note` TEXT NULL,' +
      '  `spid_gestore` VARCHAR(255) NULL,' +
      '  `spid_nome_utente` VARCHAR(255) NULL,' +
      '  `spid_password` VARCHAR(255) NULL,' +
      '  `spid_pin_applicazione` VARCHAR(255) NULL,' +
      '  `cie_password` VARCHAR(255) NULL,' +
      '  `cie_pin` VARCHAR(255) NULL,' +
      '  `ts_pin` VARCHAR(255) NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`)' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  },
  {
    nome: 'verifiche_antiriciclaggio',
    sql: 'CREATE TABLE IF NOT EXISTS `verifiche_antiriciclaggio` (' +
      '  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,' +
      '  `tipo` VARCHAR(10) NOT NULL DEFAULT \'pf\',' +
      '  `codice_fiscale` VARCHAR(16) NOT NULL,' +
      '  `cognome` VARCHAR(255) NULL,' +
      '  `nome` VARCHAR(255) NULL,' +
      '  `ragione_sociale` VARCHAR(255) NULL,' +
      '  `codice_fascicolo` VARCHAR(64) NOT NULL,' +
      '  `data_prossima_verifica` DATE NULL,' +
      '  `data_fine_monitoraggio` DATE NULL,' +
      '  `data_cessazione` DATE NULL,' +
      '  `data_fine_mandato` DATE NULL,' +
      '  `note` TEXT NULL,' +
      '  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,' +
      '  PRIMARY KEY (`id`)' +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  }
];

async function ensureTabella(tabella, sql) {
  const [rows] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables ' +
    'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    [DB_NAME, tabella]
  );
  if (rows[0] && rows[0].n > 0) return false;
  await pool.query(sql);
  meta = null;
  metaPromise = null;
  return true;
}

async function ensureColonna(tabella, colonna, definizione) {
  const [rows] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.columns ' +
    'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB_NAME, tabella, colonna]
  );
  if (rows[0] && rows[0].n > 0) return false;
  await pool.query('ALTER TABLE `' + tabella + '` ADD COLUMN `' + colonna + '` ' + definizione);
  meta = null;
  metaPromise = null;
  return true;
}

async function ensureColonnaModificata(tabella, colonna, definizione) {
  const [rows] = await pool.query(
    'SELECT IS_NULLABLE FROM information_schema.columns ' +
    'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB_NAME, tabella, colonna]
  );
  if (!rows[0]) return false;
  if (rows[0].IS_NULLABLE === 'YES') return false;
  await pool.query('ALTER TABLE `' + tabella + '` MODIFY COLUMN `' + colonna + '` ' + definizione);
  meta = null;
  metaPromise = null;
  return true;
}

async function ensureColonnaTesto(tabella, colonna) {
  const [rows] = await pool.query(
    'SELECT DATA_TYPE FROM information_schema.columns ' +
    'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB_NAME, tabella, colonna]
  );
  if (!rows[0] || rows[0].DATA_TYPE === 'text') return false;
  await pool.query('ALTER TABLE `' + tabella + '` MODIFY COLUMN `' + colonna + '` TEXT NULL');
  meta = null;
  metaPromise = null;
  return true;
}

// ------------------------------------------------------------------
// Errori "amichevoli" (il messaggio arriva al frontend in error.message)
// ------------------------------------------------------------------
function apiErr(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function isConnRefused(e) {
  return /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|PROTOCOL_CONNECTION_LOST|ER_CONN_/i.test(e.code || '') ||
         /ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(e.message || '');
}

function dbError(e) {
  if (isConnRefused(e)) {
    return apiErr(503,
      'Impossibile connettersi a MySQL su ' + DB_HOST + ':' + DB_PORT +
      '. Controlla che il servizio MySQL sia avviato e le credenziali nel file .env.');
  }
  const msg = (e && e.message) ? e.message : String(e);
  if (/ER_BAD_DB_ERROR|Unknown database/i.test(msg)) {
    return apiErr(503,
      'Database "' + DB_NAME + '" non trovato su MySQL. ' +
      'Importa il file schema.sql (crea database, tabelle e dati di esempio), poi riavvia.');
  }
  return apiErr(500, 'Errore database: ' + msg);
}

// ------------------------------------------------------------------
// Costruzione SQL parametrizzata (mai concatenare valori utente)
// ------------------------------------------------------------------
function sanitize(v) {
  if (v === true) return 1;
  if (v === false) return 0;
  return v;
}

function assertColumn(cols, name) {
  if (!cols.includes(name)) {
    throw apiErr(400, 'Colonna non riconosciuta: ' + name);
  }
}

function resolveColumns(cols, columnsStr) {
  const names = (!columnsStr || columnsStr === '*')
    ? cols.slice()
    : String(columnsStr).split(',').map((s) => s.trim()).filter(Boolean);
  if (names.length === 0) names.push(...cols);
  names.forEach((n) => assertColumn(cols, n));
  return names.map((n) => '`' + n + '`').join(', ');
}

function buildWhere(cols, filters) {
  const clauses = [];
  const vals = [];
  (filters || []).forEach((f) => {
    if (!f || typeof f.col !== 'string') {
      throw apiErr(400, 'Filtro non valido nella richiesta');
    }
    assertColumn(cols, f.col);
    if (f.op === 'eq') {
      clauses.push('`' + f.col + '` = ?');
      vals.push(sanitize(f.val));
    } else if (f.op === 'in') {
      const arr = Array.isArray(f.val) ? f.val : [];
      if (arr.length === 0) {
        clauses.push('1 = 0'); // nessun valore: nessuna riga corrisponde
      } else {
        clauses.push('`' + f.col + '` IN (' + arr.map(() => '?').join(', ') + ')');
        arr.forEach((v) => vals.push(sanitize(v)));
      }
    } else {
      throw apiErr(400, 'Operatore di filtro non supportato: ' + f.op);
    }
  });
  return { sql: clauses.length ? ' WHERE ' + clauses.join(' AND ') : '', vals };
}

function toInsertRows(d) {
  if (d == null) return [];
  return Array.isArray(d) ? d : [d];
}

// ------------------------------------------------------------------
// Esecuzione delle operazioni
// ------------------------------------------------------------------
async function tableColumns(table) {
  let m;
  try {
    m = await loadMeta();
  } catch (e) {
    throw dbError(e);
  }
  const cols = m[table];
  if (!cols || cols.length === 0) {
    throw apiErr(503,
      'Tabella "' + table + '" non trovata nel database "' + DB_NAME + '". ' +
      'Importa il file schema.sql in MySQL e riavvia il server.');
  }
  return cols;
}

async function doSelect(table, cols, columnsStr, filters) {
  const colList = resolveColumns(cols, columnsStr);
  const where = buildWhere(cols, filters);
  const sql = 'SELECT ' + colList + ' FROM `' + table + '`' + where.sql + ' ORDER BY `id`';
  const [rows] = await pool.query(sql, where.vals);
  return rows;
}

async function doInsert(table, cols, columnsStr, data) {
  const rowsIn = toInsertRows(data);
  if (rowsIn.length === 0) return [];

  const keys = Array.from(new Set(rowsIn.flatMap((r) => Object.keys(r || {}))))
    .filter(Boolean);
  if (keys.length === 0) {
    throw apiErr(400, 'Nessun campo da inserire');
  }
  keys.forEach((k) => assertColumn(cols, k));

  const colList = keys.map((k) => '`' + k + '`').join(', ');
  const placeholders = keys.map(() => '?').join(', ');
  const values = rowsIn.map((r) => keys.map((k) => sanitize(r[k])));

  const sql = 'INSERT INTO `' + table + '` (' + colList + ') VALUES ' +
    values.map(() => '(' + placeholders + ')').join(', ');
  const [ins] = await pool.query(sql, values.flat());

  // L'inserimento puo' avere colonne calcolate dal trigger (es.
  // prossima_scadenza): rilegge le righe inserite con i dati finali.
  if (!ins.insertId || values.length === 0) return [];
  const first = ins.insertId;
  const last = first + values.length - 1;
  const backCols = resolveColumns(cols, columnsStr);
  const [selRows] = await pool.query(
    'SELECT ' + backCols + ' FROM `' + table + '` WHERE `id` BETWEEN ? AND ? ORDER BY `id`',
    [first, last]
  );
  return selRows;
}

async function doUpdate(table, cols, data, filters) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw apiErr(400, 'Dati di aggiornamento non validi');
  }
  const keys = Object.keys(data).filter(Boolean);
  if (keys.length === 0) {
    throw apiErr(400, 'Nessun campo da aggiornare');
  }
  keys.forEach((k) => assertColumn(cols, k));
  const setSql = keys.map((k) => '`' + k + '` = ?').join(', ');
  const where = buildWhere(cols, filters);
  const sql = 'UPDATE `' + table + '` SET ' + setSql + where.sql;
  const vals = keys.map((k) => sanitize(data[k])).concat(where.vals);
  const [res] = await pool.query(sql, vals);
  return { affectedRows: res.affectedRows };
}

async function doDelete(table, cols, filters) {
  const where = buildWhere(cols, filters);
  const sql = 'DELETE FROM `' + table + '`' + where.sql;
  const [res] = await pool.query(sql, where.vals);
  return { affectedRows: res.affectedRows };
}

async function handleQuery(body) {
  if (!body || typeof body !== 'object') throw apiErr(400, 'Richiesta non valida');
  const table = body.table;
  if (!TABLES.has(table)) throw apiErr(400, 'Tabella non consentita: ' + table);

  const cols = await tableColumns(table);
  const columnsStr = body.columns || '*';
  const filters = body.filters;

  switch (body.op) {
    case 'select':
      return { data: await doSelect(table, cols, columnsStr, filters) };
    case 'insert':
      return { data: await doInsert(table, cols, columnsStr, body.data) };
    case 'update':
      return { data: null, ...(await doUpdate(table, cols, body.data, filters)) };
    case 'delete':
      return { data: null, ...(await doDelete(table, cols, filters)) };
    default:
      throw apiErr(400, 'Operazione non supportata: ' + body.op);
  }
}

// ------------------------------------------------------------------
// Backup del database
// ------------------------------------------------------------------
// Il backup e' un unico file .sql (dump completo: struttura, dati e trigger),
// che il pulsante "Effettua Backup" dell'app scarica dal browser.

function nomeTabella(id) {
  return '`' + String(id).replace(/`/g, '') + '`';
}

// Nome del file scaricato, es. backup_gestione_contratti_affitto.sql
// Il nome e' fisso: un nuovo backup sostituisce il precedente nella cartella Download.
function nomeFileBackup(estensione) {
  return 'backup_gestione_contratti_affitto.' + estensione;
}

async function elencoTabelle() {
  const [rows] = await pool.query(
    "SELECT TABLE_NAME FROM information_schema.tables " +
    "WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
    [DB_NAME]
  );
  return rows.map((r) => r.TABLE_NAME);
}

// Valore trasformato in letterale SQL, con l'escape corretto per MySQL.
function letteraleSql(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (Buffer.isBuffer(v)) return '0x' + v.toString('hex');
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return "'" + v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate()) + ' ' +
      p(v.getHours()) + ':' + p(v.getMinutes()) + ':' + p(v.getSeconds()) + "'";
  }
  return "'" + String(v)
    .replace(/\\/g, '\\\\')
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z')
    .replace(/'/g, "\\'") + "'";
}

// Dump .sql: per ogni tabella DROP + CREATE (da SHOW CREATE TABLE) + INSERT.
async function buildSqlDump() {
  const tabelle = await elencoTabelle();
  const out = [];

  out.push('-- ============================================================');
  out.push('-- Backup database `' + DB_NAME + '`');
  out.push('-- Generato il ' + new Date().toLocaleString('it-IT'));
  out.push('--');
  out.push('-- Per ripristinare i dati importa questo file in MySQL:');
  out.push('--   riga di comando:  mysql -u root -p < ' + nomeFileBackup('sql'));
  out.push('--   oppure:          phpMyAdmin / MySQL Workbench -> Importa');
  out.push('-- Il database viene creato automaticamente se non esiste.');
  out.push('-- Contiene tutte le tabelle del database con tutti i loro dati e i trigger.');
  out.push('-- ATTENZIONE: le tabelle esistenti vengono sostituite dai dati del backup.');
  out.push('-- ============================================================');
  out.push('');
  out.push('SET NAMES utf8mb4;');
  // Crea (se manca) e seleziona il database: cosi' il file si importa anche
  // su un server nuovo, con un solo comando.
  out.push('CREATE DATABASE IF NOT EXISTS ' + nomeTabella(DB_NAME) +
    ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
  out.push('USE ' + nomeTabella(DB_NAME) + ';');
  out.push('');
  out.push('SET FOREIGN_KEY_CHECKS = 0;');
  out.push('');

  for (const t of tabelle) {
    const [ddlRows] = await pool.query('SHOW CREATE TABLE ' + nomeTabella(t));
    const ddl = ddlRows[0] && (ddlRows[0]['Create Table'] || ddlRows[0]['Create View']);
    if (!ddl) continue;

    out.push('-- ------------------------------------------------------------');
    out.push('-- Tabella `' + t + '`');
    out.push('-- ------------------------------------------------------------');
    out.push('DROP TABLE IF EXISTS ' + nomeTabella(t) + ';');
    out.push(ddl + ';');

    const [righe] = await pool.query('SELECT * FROM ' + nomeTabella(t));
    if (righe.length > 0) {
      const colonne = Object.keys(righe[0]);
      const colList = colonne.map(nomeTabella).join(', ');
      const CHUNK = 100; // blocchi da 100 righe, file piu' leggibile
      for (let i = 0; i < righe.length; i += CHUNK) {
        const blocco = righe.slice(i, i + CHUNK);
        out.push('INSERT INTO ' + nomeTabella(t) + ' (' + colList + ') VALUES');
        out.push(blocco
          .map((r) => '(' + colonne.map((c) => letteraleSql(r[c])).join(', ') + ')')
          .join(',\n') + ';');
      }
    }
    out.push('');
  }

  // Trigger: non sono inclusi in SHOW CREATE TABLE, quindi vanno salvati a
  // parte. Vengono ricreati DOPO i dati, cosi' le INSERT del backup non li
  // fanno scattare (i valori salvati restano quelli del momento del backup).
  let trigger = [];
  try {
    const [rows] = await pool.query('SHOW TRIGGERS FROM ' + nomeTabella(DB_NAME));
    trigger = rows;
  } catch (e) {
    console.warn('Backup: impossibile leggere i trigger (' + (e.message || e) + ')');
  }
  if (trigger.length > 0) {
    out.push('-- ------------------------------------------------------------');
    out.push('-- Trigger (' + trigger.length + ')');
    out.push('-- ------------------------------------------------------------');
    // Il corpo del trigger contiene ';', quindi serve un delimitatore diverso
    // (come fa mysqldump): capito da mysql da riga di comando e da phpMyAdmin.
    out.push('DELIMITER $$');
    for (const t of trigger) {
      // Il nome del trigger puo' arrivare con maiuscole diverse (Trigger/TRIGGER)
      const nome = t.Trigger || t.TRIGGER || t.trigger;
      let crea = t['SQL Original Statement'] || t['Create Trigger'] || t['CREATE TRIGGER'] || '';
      // Il DEFINER (es. `root`@`localhost`) viene tolto: cosi' il backup si
      // importa anche con un utente MySQL diverso da quello che l'ha creato.
      crea = crea.replace(/DEFINER=\S+\s*/i, '');
      if (!nome || !crea) continue;
      out.push('DROP TRIGGER IF EXISTS ' + nomeTabella(nome) + '$$');
      out.push(crea + '$$');
    }
    out.push('DELIMITER ;');
    out.push('');
  }

  out.push('SET FOREIGN_KEY_CHECKS = 1;');
  out.push('');
  return out.join('\n');
}

// ------------------------------------------------------------------
// App Express
// ------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '1mb' }));

// Health check utile per verificare che MySQL sia raggiungibile
app.get('/api/health', async (req, res) => {
  try {
    const [[r]] = await pool.query('SELECT VERSION() AS v');
    res.json({ ok: true, db: 'mysql', version: r.v, database: DB_NAME });
  } catch (e) {
    res.json({ ok: false, db: 'mysql', error: dbError(e).message });
  }
});

app.post('/api/query', async (req, res) => {
  try {
    const out = await handleQuery(req.body);
    res.json(out);
  } catch (e) {
    if (e.status !== 503 && e.status !== 400) console.error('Errore API /api/query:', e);
    res.status(e.status || 500).json({ error: e.message || String(e) });
  }
});

// Backup: scarica il dump .sql completo del database (struttura + dati)
app.get('/api/backup/sql', async (req, res) => {
  try {
    const dump = await buildSqlDump();
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + nomeFileBackup('sql') + '"');
    res.send(dump);
  } catch (e) {
    console.error('Errore backup SQL:', e);
    const d = dbError(e);
    res.status(d.status || 503).json({ error: d.message });
  }
});

// Errori JSON malformati in ingresso
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'JSON non valido nella richiesta' });
    return;
  }
  next(err);
});

// File statici dell'app (stessa origin: nessun problema di CORS)
app.use(express.static(path.join(__dirname)));

// Arresto richiesto da "Ferma Gestione Contratti.cmd".
// Il server si chiude da solo: funziona sempre, anche quando Windows non
// lascia chiudere il processo dall'esterno perche' gira con i permessi di
// amministratore (e' cosi' che lo avvia l'avvio automatico) e anche sui PC
// dove netstat/WMI non riescono a dire quale processo tiene la porta 3000.
// Accettato solo da questo PC e solo con il token scritto nel file del PID.
app.post('/api/shutdown', (req, res) => {
  const remoto = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (remoto !== '127.0.0.1' && remoto !== '::1') {
    res.status(403).json({ error: 'Arresto consentito solo da questo PC' });
    return;
  }
  if ((req.get('x-shutdown-token') || '') !== TOKEN_ARRESTO) {
    res.status(403).json({ error: 'Token di arresto non valido' });
    return;
  }
  res.json({ ok: true });
  // Risponde al browser/script e poi chiude: la risposta deve partire prima.
  setTimeout(() => chiusuraOrdinata(0), 100);
});

const server = app.listen(PORT, () => {
  console.log('==============================================');
  console.log('  Gestione Contratti di Affitto - MySQL');
  console.log('  Apri l\'app su:  http://localhost:' + PORT);
  console.log('==============================================');
  // Il PID viene scritto solo ora, a server effettivamente in ascolto:
  // cosi' "Ferma Gestione Contratti.cmd" trova un processo che risponde.
  scriviPidFile();
});

// Chiusura ordinata: toglie il file del PID, smette di accettare richieste,
// chiude le connessioni a MySQL e termina. Se la chiusura del pool si blocca,
// esce comunque dopo 3 secondi.
let chiusuraIniziata = false;
function chiusuraOrdinata(codice) {
  if (chiusuraIniziata) return;
  chiusuraIniziata = true;
  rimuoviPidFile();
  try { server.close(); } catch (e) { /* gia' chiuso */ }
  setTimeout(() => process.exit(codice || 0), 3000).unref();
  pool.end().then(
    () => process.exit(codice || 0),
    () => process.exit(codice || 0)
  );
}

// Alla chiusura (anche con Ctrl+C) il file del PID viene rimosso.
process.on('exit', rimuoviPidFile);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((segnale) => {
  process.on(segnale, () => chiusuraOrdinata(0));
});

// All'avvio: crea il database se manca e verifica la connessione
(async () => {
  try {
    const boot = await mysql.createConnection({
      host: DB_HOST,
      port: DB_PORT,
      user: DB_USER,
      password: DB_PASSWORD
    });
    await boot.query(
      'CREATE DATABASE IF NOT EXISTS `' + DB_NAME + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
    );
    await boot.end();
    const [[r]] = await pool.query('SELECT VERSION() AS v');
    console.log('Connesso a MySQL ' + r.v + ' (database: ' + DB_NAME + ')');
    // Crea prima le tabelle introdotte dopo l'importazione iniziale dello
    // schema, cosi' le colonne nuove possono essere aggiunte subito anche su
    // un database creato dal server.
    for (const t of TABELLE_AGGIUNTE) {
      try {
        if (await ensureTabella(t.nome, t.sql)) {
          console.log('Creata tabella ' + t.nome + ' nel database.');
        }
      } catch (e) {
        console.warn('ATTENZIONE: impossibile creare la tabella ' + t.nome +
          '. Importa lo schema aggiornato (' + (e.message || e) + ')');
      }
    }
    // Aggiunge le colonne introdotte dopo l'importazione iniziale dello schema
    for (const [tabella, colonna, definizione] of COLONNE_AGGIUNTE) {
      try {
        if (await ensureColonna(tabella, colonna, definizione)) {
          console.log('Aggiunta colonna ' + tabella + '.' + colonna + ' al database.');
        }
      } catch (e) {
        console.warn('ATTENZIONE: impossibile aggiungere ' + tabella + '.' + colonna +
          '. Importa lo schema aggiornato (' + (e.message || e) + ')');
      }
    }
    // Aggiorna le colonne cambiate dopo la prima versione dello schema
    for (const [tabella, colonna, definizione] of COLONNE_MODIFICATE) {
      try {
        if (await ensureColonnaModificata(tabella, colonna, definizione)) {
          console.log('Aggiornata colonna ' + tabella + '.' + colonna + ' al database.');
        }
      } catch (e) {
        console.warn('ATTENZIONE: impossibile aggiornare ' + tabella + '.' + colonna +
          '. Importa lo schema aggiornato (' + (e.message || e) + ')');
      }
    }
    // Converte in TEXT le colonne che ora contengono piu' valori per riga
    for (const [tabella, colonna] of COLONNE_TESTO) {
      try {
        if (await ensureColonnaTesto(tabella, colonna)) {
          console.log('Convertita in TEXT la colonna ' + tabella + '.' + colonna + '.');
        }
      } catch (e) {
        console.warn('ATTENZIONE: impossibile convertire ' + tabella + '.' + colonna +
          ' in TEXT. Importa lo schema aggiornato (' + (e.message || e) + ')');
      }
    }
    try {
      const m = await loadMeta();
      const nTables = Object.keys(m).length;
      if (nTables === 0) {
        console.warn('ATTENZIONE: il database "' + DB_NAME + '" non contiene le tabelle dell\'app.');
        console.warn('Importa il file schema.sql in MySQL, poi riavvia il server.');
      } else {
        console.log('Tabelle trovate (' + nTables + '): l\'app e\' pronta.');
      }
    } catch (metaErr) {
      console.warn('ATTENZIONE: tabelle non verificate (' + metaErr.message + ')');
    }
  } catch (e) {
    console.warn('MySQL non raggiungibile su ' + DB_HOST + ':' + DB_PORT + ' (' + (e.message || e) + ')');
    console.warn('Avvia MySQL e importa il file schema.sql, poi riavvia il server.');
  }
})();
