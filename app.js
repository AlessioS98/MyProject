/* ============================================
   Gestione Contratti di Affitto - MySQL
   (API locale Node.js/Express + database MySQL)
   ============================================ */

// --- DB Init (MySQL) ---
// Sostituisce il vecchio client Supabase (PostgreSQL): MySqlDb
// (definito in db-client.js) parla con server.js, che esegue le
// query su MySQL mantenendo la stessa interfaccia di supabase-js
// usata dal resto dell'app ({ data, error } e catena .eq/.in/...).
const db = new MySqlDb();

// --- Data Cache ---
var appData = { contratti: [], persone: [], immobili: [], scadenze: [], canoni_annuali: [], contratto_locatori: [], contratto_conduttori: [], contratto_immobili: [], deleghe: [], marchi: [], promemoria: [], verifiche: [], servizi_firma: [] };

// --- Utility Functions ---
function formatCurrency(n) {
    if (n == null) return '€0';
    // useGrouping: 'always' forza il separatore delle migliaia anche sui
    // numeri di 4 cifre: la locale it-IT (CLDR, minimumGroupingDigits=2)
    // raggrupperebbe solo da 5 cifre in su (1000 -> "1000,00 €",
    // 10000 -> "10.000,00 €"). Cosi' 1000 diventa "1.000,00 €".
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(n);
}
function formatDate(d) {
    if (!d) return '-';
    return new Date(d).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
}
function daysUntil(d) {
    var n = new Date(); n.setHours(0,0,0,0);
    var t = new Date(d); t.setHours(0,0,0,0);
    // Math.round (non Math.ceil): le due mezzanotti locali possono distare
    // 23 o 25 ore quando nel mezzo cade un cambio ora legale/solare; con
    // ceil una scadenza a +30 gg (o negli ultimi 7 gg) verrebbe calcolata
    // come 31 (o 8) giorni e la notifica non scattarebbe.
    return Math.round((t - n) / 864e5);
}
function getStatusLabel(s) {
    return { attivo: 'Attivo', scaduto: 'Scaduto', chiuso: 'Chiuso', sospeso: 'Sospeso', completato: 'Completato', completata: 'Completata', scaduta: 'Scaduta', 'in-attesa': 'In Attesa' }[s] || s;
}

// --- Stati archiviati delle scadenze ---
// 'completata': versamento effettuato, completato manualmente dall'utente
// ('completato' resta accettato per compatibilita' con vecchi record).
// 'scaduta': scadenza gia' passata archiviata in automatico dal sistema,
// NON pagata: viene mostrata nelle liste come "Scaduta", non come "Completata".
function isScadenzaCompletata(s) {
    return s.stato === 'completata' || s.stato === 'completato';
}
function isScadenzaScaduta(s) {
    return s.stato === 'scaduta';
}
// Archiviata = completata manualmente OPPURE scaduta e archiviata in automatico.
function isScadenzaArchiviata(s) {
    return isScadenzaCompletata(s) || isScadenzaScaduta(s);
}

function getScadenzaIcon(t) {
    return { canone: 'fa-euro-sign', imposta: 'fa-file-invoice', bolletta: 'fa-bolt', sicurezza: 'fa-shield-alt', rinnovo: 'fa-sync-alt', versamento: 'fa-landmark' }[t] || 'fa-calendar';
}

// Icona di pericolo per le scadenze ormai passate: al posto
// dell'evidenziazione rossa della riga (promemoria scaduti e date
// antiriciclaggio scadute) si mostra questo simboletto accanto al dato.
function iconaScaduto(titolo) {
    return '<span class="icona-scaduto" title="' + (titolo || 'Scaduto') + '"><i class="fas fa-triangle-exclamation"></i></span>';
}
function closeSidebar() { document.getElementById('sidebar').classList.remove('open'); }
function showToast(msg, type, durataMs) {
    type = type || 'info';
    var c = document.getElementById('toastContainer');
    var t = document.createElement('div');
    t.className = 'toast ' + type;
    var icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
    t.innerHTML = '<i class="fas ' + (icons[type] || icons.info) + '"></i><span>' + msg + '</span>';
    c.appendChild(t);
    // Durata standard 5 secondi; chi chiama showToast può passarne una
    // maggiore (es. gli annunci di nuove notifiche, più lunghi da leggere)
    setTimeout(function() { t.remove(); }, durataMs || 5000);
}

// --- Toggle Locatore Type ---
function toggleLocatoreType(tipo, rowEl) {
    var container = rowEl || document;
    var locNomeEl = container.querySelector('.loc-nome');
    var locCognomeEl = container.querySelector('.loc-cognome');
    var locRsEl = container.querySelector('.loc-rs');
    var locNomeGroup = locNomeEl ? locNomeEl.closest('.form-group') : null;
    var locCognomeGroup = locCognomeEl ? locCognomeEl.closest('.form-group') : null;
    var locRsGroup = locRsEl ? locRsEl.closest('.form-group') : null;
    if (tipo === 'azienda') {
        if (locNomeEl) locNomeEl.disabled = true;
        if (locCognomeEl) locCognomeEl.disabled = true;
        if (locRsEl) locRsEl.disabled = false;
        if (locNomeGroup) locNomeGroup.style.opacity = '0.4';
        if (locCognomeGroup) locCognomeGroup.style.opacity = '0.4';
        if (locRsGroup) locRsGroup.style.opacity = '1';
    } else {
        if (locNomeEl) locNomeEl.disabled = false;
        if (locCognomeEl) locCognomeEl.disabled = false;
        if (locRsEl) locRsEl.disabled = true;
        if (locNomeGroup) locNomeGroup.style.opacity = '1';
        if (locCognomeGroup) locCognomeGroup.style.opacity = '1';
        if (locRsGroup) locRsGroup.style.opacity = '0.4';
    }
}




function toggleConduttoreType(tipo, rowEl) {
    var container = rowEl || document;
    var conNomeEl = container.querySelector('.cond-nome');
    var conCognomeEl = container.querySelector('.cond-cognome');
    var conRsEl = container.querySelector('.cond-rs');
    var conNomeGroup = conNomeEl ? conNomeEl.closest('.form-group') : null;
    var conCognomeGroup = conCognomeEl ? conCognomeEl.closest('.form-group') : null;
    var conRsGroup = conRsEl ? conRsEl.closest('.form-group') : null;
    if (tipo === 'azienda') {
        if (conNomeEl) conNomeEl.disabled = true;
        if (conCognomeEl) conCognomeEl.disabled = true;
        if (conRsEl) conRsEl.disabled = false;
        if (conNomeGroup) conNomeGroup.style.opacity = '0.4';
        if (conCognomeGroup) conCognomeGroup.style.opacity = '0.4';
        if (conRsGroup) conRsGroup.style.opacity = '1';
    } else {
        if (conNomeEl) conNomeEl.disabled = false;
        if (conCognomeEl) conCognomeEl.disabled = false;
        if (conRsEl) conRsEl.disabled = true;
        if (conNomeGroup) conNomeGroup.style.opacity = '1';
        if (conCognomeGroup) conCognomeGroup.style.opacity = '1';
        if (conRsGroup) conRsGroup.style.opacity = '0.4';
    }
}

// Nuova Delega: tipo Persona Fisica / Azienda, con la stessa logica delle
// righe locatore/conduttore del contratto: i campi che non servono al tipo
// scelto vengono disabilitati e attenuati, gli altri restano attivi.
function getDelegaType() {
    var radio = document.querySelector('input[name="dl_tipo"]:checked');
    return radio ? radio.value : 'pf';
}

function toggleDelegaType(tipo) {
    var isAzienda = tipo === 'azienda';
    // Cambiando tipo i suggerimenti sul codice fiscale già aperti non valgono più
    document.querySelectorAll('.cf-suggestions.show').forEach(function(el) { el.classList.remove('show'); });
    var cogEl = document.getElementById('dl_cognome');
    var nomEl = document.getElementById('dl_nome');
    var rsEl = document.getElementById('dl_rs');
    var grpCog = document.getElementById('dlGrpCognome');
    var grpNom = document.getElementById('dlGrpNome');
    var grpRs = document.getElementById('dlGrpRs');
    if (cogEl) cogEl.disabled = isAzienda;
    if (nomEl) nomEl.disabled = isAzienda;
    if (rsEl) rsEl.disabled = !isAzienda;
    if (grpCog) grpCog.style.opacity = isAzienda ? '0.4' : '1';
    if (grpNom) grpNom.style.opacity = isAzienda ? '0.4' : '1';
    if (grpRs) grpRs.style.opacity = isAzienda ? '1' : '0.4';
}

// --- Resolve names from IDs ---
function getPersona(id) {
    return appData.persone.find(function(p) { return p.id === id; }) || null;
}
function getPersonaLabel(id) {
    var p = getPersona(id);
    if (!p) return 'N/A';
    return getPersonaDisplayLabel(p);
}
function getImmobile(id) {
    return appData.immobili.find(function(i) { return i.id === id; }) || null;
}
// --- Multi-immobile helpers (tabella ponte contratto_immobili) ---
// Come per locatori/conduttori: la tabella ponte ha la precedenza, ma se un
// contratto non ha righe (creato prima di questa funzione) si usa il vecchio
// contratti.immobile_id come singolo immobile.
function getImmobiliRelsByContratto(contrattoId) {
    var rels = appData.contratto_immobili.filter(function(r) { return r.contratto_id === contrattoId; });
    if (rels.length === 0) {
        var c = appData.contratti.find(function(x) { return x.id === contrattoId; });
        var i = c && c.immobile_id ? getImmobile(c.immobile_id) : null;
        return i ? [i] : [];
    }
    return rels.map(function(r) { return getImmobile(r.immobile_id); }).filter(Boolean);
}
function getImmobiliLabel(contrattoId) {
    var imms = getImmobiliRelsByContratto(contrattoId);
    if (imms.length === 0) return 'N/A';
    return imms.map(function(i) { return i.indirizzo + ', ' + i.citta; }).join(' | ');
}

// --- Multi-person helpers (tabelle ponte) ---
function getLocatoriByContratto(contrattoId) {
    var rels = appData.contratto_locatori.filter(function(r) { return r.contratto_id === contrattoId; });
    if (rels.length === 0) {
        // Fallback to old single locatore_id
        var c = appData.contratti.find(function(x) { return x.id === contrattoId; });
        if (c && c.locatore_id) {
            var p = getPersona(c.locatore_id);
            return p ? [p] : [];
        }
        return [];
    }
    return rels.map(function(r) { return getPersona(r.persona_id); }).filter(Boolean);
}
function getConduttoriByContratto(contrattoId) {
    var rels = appData.contratto_conduttori.filter(function(r) { return r.contratto_id === contrattoId; });
    if (rels.length === 0) {
        // Fallback to old single conduttore_id
        var c = appData.contratti.find(function(x) { return x.id === contrattoId; });
        if (c && c.conduttore_id) {
            var p = getPersona(c.conduttore_id);
            return p ? [p] : [];
        }
        return [];
    }
    return rels.map(function(r) { return getPersona(r.persona_id); }).filter(Boolean);
}
// Persone + data di inizio (decorrenza) del legame con il contratto.
// In fase di creazione la data viene precompilata con quella del contratto
// (modificabile): qui restituisce il valore salvato, con fallback su quella
// del contratto per i record creati prima delle date per singola persona.
function getLocatoriRelsByContratto(contrattoId) {
    var c = appData.contratti.find(function(x) { return x.id === contrattoId; });
    var rels = appData.contratto_locatori.filter(function(r) { return r.contratto_id === contrattoId; });
    if (rels.length === 0 && c && c.locatore_id) {
        var p = getPersona(c.locatore_id);
        return p ? [{ persona: p, data_decorrenza: c.data_decorrenza, data_chiusura: c.data_chiusura }] : [];
    }
    return rels.map(function(r) {
        return { persona: getPersona(r.persona_id), data_decorrenza: r.data_decorrenza, data_chiusura: r.data_chiusura };
    }).filter(function(x) { return x.persona; });
}
function getConduttoriRelsByContratto(contrattoId) {
    var c = appData.contratti.find(function(x) { return x.id === contrattoId; });
    var rels = appData.contratto_conduttori.filter(function(r) { return r.contratto_id === contrattoId; });
    if (rels.length === 0 && c && c.conduttore_id) {
        var p = getPersona(c.conduttore_id);
        return p ? [{ persona: p, data_decorrenza: c.data_decorrenza, data_chiusura: c.data_chiusura }] : [];
    }
    return rels.map(function(r) {
        return { persona: getPersona(r.persona_id), data_decorrenza: r.data_decorrenza, data_chiusura: r.data_chiusura };
    }).filter(function(x) { return x.persona; });
}
function getPersonaDisplayLabel(p) {
    if (!p) return 'N/A';
    // Azienda: ragione_sociale impostata, nome/cognome vuoti
    if (p.ragione_sociale && !p.nome && !p.cognome) return p.ragione_sociale;
    // Persona fisica: nome e cognome
    return p.nome + ' ' + p.cognome;
}
function getLocatoriLabel(contrattoId) {
    var locs = getLocatoriByContratto(contrattoId);
    if (locs.length === 0) return 'N/A';
    return locs.map(function(p) { return getPersonaDisplayLabel(p); }).join(', ');
}
function getConduttoriLabel(contrattoId) {
    var conds = getConduttoriByContratto(contrattoId);
    if (conds.length === 0) return 'N/A';
    return conds.map(function(p) { return getPersonaDisplayLabel(p); }).join(', ');
}
// Etichetta con COGNOME prima del NOME (usata nella lista contratti)
function getPersonaCognomeNomeLabel(p) {
    if (!p) return 'N/A';
    if (p.ragione_sociale && !p.nome && !p.cognome) return p.ragione_sociale;
    return (p.cognome || '') + ' ' + (p.nome || '');
}
function getLocatoriCognomeNomeLabel(contrattoId) {
    var locs = getLocatoriByContratto(contrattoId);
    if (locs.length === 0) return 'N/A';
    return locs.map(function(p) { return getPersonaCognomeNomeLabel(p); }).join(', ');
}
function getConduttoriCognomeNomeLabel(contrattoId) {
    var conds = getConduttoriByContratto(contrattoId);
    if (conds.length === 0) return 'N/A';
    return conds.map(function(p) { return getPersonaCognomeNomeLabel(p); }).join(', ');
}
// Chiave di ordinamento di un soggetto (persona o azienda): il confronto
// principale usa il Cognome e, per le aziende (senza cognome), la Ragione
// Sociale, così persone fisiche e aziende si alternano in un'unica lista
// alfabetica. A parità valgono ragione sociale e nome.
// Usata da deleghe, marchi e contratti.
function chiaveOrdinamentoSoggetto(p) {
    var cognome = String((p && p.cognome) || '').trim().toLowerCase();
    var ragione = String((p && p.ragione_sociale) || '').trim().toLowerCase();
    var nome = String((p && p.nome) || '').trim().toLowerCase();
    // Per le aziende il cognome manca: al suo posto si usa la ragione sociale
    return [cognome || ragione, ragione, nome];
}

function confrontaChiaviSoggetto(a, b) {
    for (var i = 0; i < 3; i++) {
        var cmp = a[i].localeCompare(b[i], 'it');
        if (cmp !== 0) return cmp;
    }
    return 0;
}

// Confronta due sequenze di soggetti (es. i locatori di un contratto):
// elemento per elemento; a parità di inizio viene prima la più corta.
function confrontaSequenzeSoggetti(a, b) {
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) {
        var cmp = confrontaChiaviSoggetto(a[i], b[i]);
        if (cmp !== 0) return cmp;
    }
    return a.length - b.length;
}
function getPersonaLabelShort(p) {
    if (!p) return 'N/A';
    if (p.ragione_sociale && !p.nome && !p.cognome) return p.ragione_sociale;
    var label = (p.nome || '') + ' ' + (p.cognome || '');
    if (p.ragione_sociale) label += ' (' + p.ragione_sociale + ')';
    return label.trim();
}
// Versione con il COGNOME prima del NOME (usata nel PDF riepilogo contratto,
// in coerenza con l'etichetta "Cognome / Nome" dei campi)
function getPersonaLabelCognomeNome(p) {
    if (!p) return 'N/A';
    if (p.ragione_sociale && !p.nome && !p.cognome) return p.ragione_sociale;
    var label = (p.cognome || '') + ' ' + (p.nome || '');
    if (p.ragione_sociale) label += ' (' + p.ragione_sociale + ')';
    return label.trim();
}

// --- Dedup anagrafiche: le stesse persone/immobili non vanno ripetute nelle liste ---
function dedupPersone(list) {
    var seen = {};
    return list.filter(function(p) {
        var key = ((p.codice_fiscale || '').trim().toUpperCase()) ||
                  getPersonaDisplayLabel(p).trim().toUpperCase();
        if (!key || seen[key]) return false;
        seen[key] = true;
        return true;
    });
}
function dedupImmobili(list) {
    var seen = {};
    return list.filter(function(i) {
        // Chiave = tutti i dati dell'immobile: solo i record identici (stesso
        // indirizzo, città, foglio, particella, sub e APE) vengono mostrati una
        // volta sola. Un immobile che differisce anche in un solo campo resta
        // distinto, anche se ha gli stessi foglio/particella/sub di un altro.
        var parts = ['indirizzo', 'citta', 'foglio', 'particella', 'sub'].map(function(k) {
            return String(i[k] == null ? '' : i[k]).trim().toLowerCase();
        });
        // Record completamente vuoto: non mostrato.
        if (parts.every(function(v) { return v === ''; })) return false;
        parts.push(i.ape ? '1' : '0');
        var key = parts.join('|');
        if (seen[key]) return false;
        seen[key] = true;
        return true;
    });
}

// --- Ordinamento delle liste Anagrafiche / Immobili ---
// Usato sia dalla finestrella delle liste sia dall'esportazione Excel, così
// l'Excel riporta le stesse righe nello stesso ordine che si vede a video.
function ordinaPersonePerLista(list) {
    return list.slice().sort(function(a, b) {
        // Cognome prima del nome
        var ka = (getPersonaCognomeNomeLabel(a)).toLowerCase();
        var kb = (getPersonaCognomeNomeLabel(b)).toLowerCase();
        return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
}
// Ordinamento degli immobili: prima Città, poi Indirizzo (confronto numerico,
// così "10" viene dopo "9"; i valori mancanti finiscono in coda). Foglio,
// particella e sub restano come ulteriore criterio per le unità dello stesso
// edificio (stesso indirizzo, dati catastali diversi).
function ordinaImmobiliPerLista(list) {
    return list.slice().sort(function(a, b) {
        var campi = ['citta', 'indirizzo', 'foglio', 'particella', 'sub'];
        for (var k = 0; k < campi.length; k++) {
            var va = (a[campi[k]] || '').toString().trim();
            var vb = (b[campi[k]] || '').toString().trim();
            if (!va && !vb) continue;
            if (!va) return 1;
            if (!vb) return -1;
            var cmp = va.localeCompare(vb, 'it', { numeric: true, sensitivity: 'base' });
            if (cmp !== 0) return cmp;
        }
        return 0;
    });
}

// --- Canoni Annuali helpers ---
function getCanoniByContratto(contrattoId) {
    return appData.canoni_annuali.filter(function(ca) { return ca.contratto_id === contrattoId; });
}
// Etichetta di tassazione di un canone (usata nel dettaglio e nel PDF riepilogo)
function getCanoneTaxLabel(ca) {
    if (!ca) return '-';
    if (ca.tassazione_cedolare_secca) return 'Cedolare Secca';
    if (parseFloat(ca.percentuale) > 0 || parseFloat(ca.valore_assoluto) > 0) {
        return 'Imposta di Registro ' + (parseFloat(ca.percentuale) || 0) + '%' + (parseFloat(ca.valore_assoluto) > 0 ? ' + ' + formatCurrency(ca.valore_assoluto) : '');
    }
    return 'Ordinaria';
}
// --- "A carico di" del canone (imposta di registro) ---
// Soggetto su cui grava l'imposta: Locatore, Conduttore o 50% (metà ciascuno,
// selezione predefinita). Il valore è informativo: non incide sui calcoli.
var CANONE_A_CARICO_DI_OPTIONS = [
    { value: 'locatore', label: 'Locatore' },
    { value: 'conduttore', label: 'Conduttore' },
    { value: '50', label: '50%' }
];
function getCanoneACaricoDiValue(aCaricoDi) {
    var v = (aCaricoDi == null ? '' : String(aCaricoDi)).trim().toLowerCase();
    var opt = CANONE_A_CARICO_DI_OPTIONS.find(function(o) { return o.value === v; });
    return opt ? opt.value : '50';
}
function getCanoneACaricoDiLabel(aCaricoDi) {
    var v = getCanoneACaricoDiValue(aCaricoDi);
    var opt = CANONE_A_CARICO_DI_OPTIONS.find(function(o) { return o.value === v; });
    return opt ? opt.label : '50%';
}

function getCanoneAttuale(contrattoId) {
    var today = new Date().toISOString().slice(0, 10);
    var canoni = getCanoniByContratto(contrattoId);
    return canoni.find(function(ca) {
        return (!ca.data_inizio || ca.data_inizio <= today) && (!ca.data_fine || ca.data_fine >= today);
    }) || canoni[canoni.length - 1] || null;
}
function getTotaleCanoniAnnui(contrattoId) {
    return getCanoniByContratto(contrattoId).reduce(function(s, ca) { return s + (ca.importo || 0); }, 0);
}

// --- Helper: aggiunge anni a una data 'YYYY-MM-DD' (senza problemi di fuso) ---
// Il 29 febbraio viene riportato al 28/02 negli anni non bisestili.
function addYearsToDateStr(dateStr, years) {
    if (!dateStr) return null;
    var d = new Date(dateStr + 'T00:00:00');
    d.setFullYear(d.getFullYear() + years);
    return toLocalDateStr(d);
}

// --- Crea le scadenze di pagamento per ogni canone del contratto ---
// Le scadenze sono ancorate alle RICORRENZE ANNUALI della decorrenza del
// contratto (stesso giorno/mese, di anno in anno), NON agli inizi delle
// annualità dei singoli canoni: così un canone che inizia a metà anno non
// spezza il ritmo annuale dei versamenti. La decorrenza della scadenza è
// l'anniversario della decorrenza del contratto; il trigger del DB calcola
// prossima_scadenza (+1 anno +30 gg). Esempio: contratto dal 18/09/21 con
// canoni 18/09/21->17/06/26 (€4000) e 18/06/26->17/09/27 (€4500): le
// scadenze restano ancorate ai 18/09 di ogni anno (18/09/21 ... 18/09/25 a
// €4000 e 18/09/26 a €4500, pagamenti 18/10/22 ... 18/10/26 e 18/10/27);
// la vecchia logica a catena avrebbe invece ripartito il ritmo dall'inizio
// del secondo canone generando 18/06/26 e 18/06/27 (pagamenti 18/07/27 e
// 18/07/28). Un canone a cedolare secca non genera scadenze: il canone che
// copre l'anniversario è quello che determina il versamento, e se è a
// cedolare non c'è imposta da versare (la DATA di pagamento può invece
// cadere in un periodo a cedolare successivo: l'imposta dell'annualità va
// comunque versata entro +1 anno +30 gg). Non duplica le scadenze già
// presenti (controllo sulla data_decorrenza dell'anniversario) e RIPARA
// quelle sbagliate: le scadenze in attesa che non corrispondono a un
// anniversario del contratto vengono eliminate e rigenerate (quelle
// archiviate non vengono toccate).
async function syncScadenzePerCanoni(contrattoId, canoni, decorrenzaFallback) {
    if (!canoni || canoni.length === 0) {
        // Nessun canone definito: scadenza unica con la decorrenza del contratto
        if (!decorrenzaFallback) return;
        var haGia = appData.scadenze.some(function(s) { return s.contratto_id === contrattoId; });
        if (haGia) return;
        var { data: insLegacy, error: errLegacy } = await db.from('scadenze').insert({
            contratto_id: contrattoId,
            data_decorrenza: decorrenzaFallback,
            importo: 0,
            stato: 'in-attesa'
        }).select();
        if (errLegacy) {
            console.error('Errore creazione scadenza:', errLegacy);
            showToast('Errore nella creazione della scadenza', 'error');
        } else if (insLegacy) {
            appData.scadenze = appData.scadenze.concat(insLegacy);
        }
        return;
    }
    // Termine oltre il quale non si generano scadenze: la chiusura del
    // contratto se presente, altrimenti la sua scadenza (o il rinnovo).
    var cLimite = getContrattoById(contrattoId);
    var limite = cLimite ? (cLimite.data_chiusura || getContrattoScadenzaEffettiva(cLimite)) : null;
    // Ancoraggio: la decorrenza del contratto è il giorno/mese di cui si
    // seguono le ricorrenze annuali (fallback: il primo canone).
    var ancora = (cLimite && cLimite.data_decorrenza) || canoni[0].data_inizio;

    // --- Autoriparazione: elimina le scadenze IN ATTESA sbagliate ---
    // Sono sbagliate le scadenze la cui decorrenza NON è un anniversario
    // dell'ancoraggio (es. 18/06/26 e 18/06/27 generate dalla vecchia logica
    // a catena che ripartiva dall'inizio di un canone a metà anno). Le
    // archiviate (scadute/completate) restano: rappresentano versamenti già
    // riconosciuti dall'utente nelle liste.
    // Una decorrenza è un anniversario dell'ancoraggio se cade nello stesso
    // giorno/mese di un anno successivo (il 29/02 viene riportato al 28/02
    // negli anni non bisestili, come in addYearsToDateStr). Nessun elenco
    // predefinito di anni: contratti più lunghi di 12 anni (es. 4+4+4) hanno
    // anniversari oltre il +12° anno e non vanno considerati sbagliati.
    var isAnniversario = function(deco) {
        if (!ancora || !deco || deco < ancora) return false;
        var dAncora = new Date(ancora + 'T00:00:00');
        var dDeco = new Date(deco + 'T00:00:00');
        return addYearsToDateStr(ancora, dDeco.getFullYear() - dAncora.getFullYear()) === deco;
    };
    var daRiparare = appData.scadenze.filter(function(s) {
        return s.contratto_id === contrattoId && s.stato === 'in-attesa' && !isAnniversario(s.data_decorrenza);
    });
    for (var r = 0; r < daRiparare.length; r++) {
        var { error: errDel } = await db.from('scadenze').delete().eq('id', daRiparare[r].id);
        if (!errDel) {
            appData.scadenze = appData.scadenze.filter(function(x) { return x.id !== daRiparare[r].id; });
        }
    }

    var esistenti = appData.scadenze.filter(function(s) { return s.contratto_id === contrattoId; });
    var daInserire = [];
    // Una scadenza per ogni RICORRENZA ANNUALE della decorrenza del contratto
    // (ancora, +1 anno, +2 anni, ...) la cui DATA DI PAGAMENTO cade ancora
    // entro il termine del contratto (chiusura se presente, altrimenti
    // scadenza o scadenza del rinnovo): il pagamento avviene all'anniversario
    // successivo + 30 giorni (prossima_scadenza, calcolata dal trigger del
    // DB) e deve essere <= limite. Così anche i contratti più lunghi di 12
    // anni (es. 4+4+4) ricevono tutte le scadenze fino al termine, senza
    // generare pagamenti oltre la fine del contratto. Senza un termine ci si
    // ferma comunque entro un orizzonte di 12 anni per non creare scadenze
    // illimitate nel futuro. Il canone che copre il giorno dell'anniversario
    // ne determina l'importo e se è a cedolare secca la scadenza non viene
    // generata (non ci sono imposte da versare). Le scadenze già presenti
    // (archiviate o create in precedenza) non vengono duplicate.
    var orizzonteMax = 12;
    if (limite && ancora) {
        var annoAncora = parseInt(ancora.slice(0, 4), 10);
        var annoLimite = parseInt(limite.slice(0, 4), 10);
        if (!isNaN(annoAncora) && !isNaN(annoLimite)) {
            orizzonteMax = Math.max(orizzonteMax, annoLimite - annoAncora + 1);
        }
    }
    for (var annoIdx = 0; annoIdx <= orizzonteMax; annoIdx++) {
        var anniversario = annoIdx === 0 ? ancora : addYearsToDateStr(ancora, annoIdx);
        if (!anniversario) break;
        // Data di pagamento dell'annualità (stessa formula del trigger del DB)
        var dataPagamento = addDaysToDateStr(addYearsToDateStr(anniversario, 1), 30);
        if (limite && dataPagamento > limite) break;  // pagamento oltre la fine del contratto
        // Canone che copre il giorno dell'anniversario: il suo importo è
        // quello del versamento. Nessun canone = nessun versamento; canone
        // a cedolare secca = nessun versamento da effettuare.
        var canoneAnn = getCanoneCheCopre(contrattoId, anniversario);
        if (!canoneAnn || canoneAnn.tassazione_cedolare_secca) continue;
        var coperto = esistenti.some(function(s) {
            return s.data_decorrenza === anniversario;
        });
        if (!coperto) {
            daInserire.push({
                contratto_id: contrattoId,
                data_decorrenza: anniversario,
                importo: canoneAnn.importo || 0,
                stato: 'in-attesa'
            });
        }
    }
    if (daInserire.length === 0) return;
    var { data: insScad, error: errScad } = await db.from('scadenze').insert(daInserire).select();
    if (errScad) {
        console.error('Errore creazione scadenze:', errScad);
        showToast('Errore nella creazione delle scadenze', 'error');
    } else if (insScad) {
        appData.scadenze = appData.scadenze.concat(insScad);
    }
}

// --- Ricalcolo delle scadenze dopo una modifica al contratto ---
// Se l'utente modifica qualcosa che intacca le scadenze (decorrenza, scadenza,
// rinnovo, chiusura, canoni, tassazione), le scadenze in attesa che non sono
// più valide vengono eliminate e gli importi disallineati vengono corretti:
// - canone del periodo a cedolare secca: nessun versamento da effettuare;
// - data della scadenza oltre il termine del contratto (chiusura se presente,
//   altrimenti scadenza o scadenza del rinnovo): non ci sono più versamenti;
// - importo diverso da quello del canone che copre la decorrenza: allineato.
// Le scadenze completate NON vengono toccate (rappresentano versamenti
// effettivamente effettuati). Le scadenze con decorrenza fuori dal ritmo
// annuale del contratto vengono riparate da syncScadenzePerCanoni, che va
// chiamata DOPO questa funzione.
async function ricalcolaScadenzeContratto(contrattoId) {
    var c = getContrattoById(contrattoId);
    if (!c) return;
    var limite = c.data_chiusura || getContrattoScadenzaEffettiva(c);
    var scadenzeContratto = appData.scadenze.filter(function(s) { return s.contratto_id === contrattoId; });
    for (var i = 0; i < scadenzeContratto.length; i++) {
        var s = scadenzeContratto[i];
        if (isScadenzaArchiviata(s)) continue;
        // Canone del periodo della scadenza (nessun fallback: senza un canone
        // che copre la decorrenza l'importo resta invariato).
        var canone = getCanoneCheCopre(contrattoId, s.data_decorrenza);
        var importoOk = !canone || parseFloat(s.importo) === parseFloat(canone.importo || 0);
        var daEliminare = (canone && canone.tassazione_cedolare_secca) ||
                          (limite && s.prossima_scadenza && s.prossima_scadenza > limite) ||
                          !importoOk;
        if (daEliminare) {
            var { error } = await db.from('scadenze').delete().eq('id', s.id);
            if (error) {
                console.error('Errore eliminazione scadenza non valida:', error);
            } else {
                appData.scadenze = appData.scadenze.filter(function(x) { return x.id !== s.id; });
            }
        }
    }
}

// --- Auto-archiviazione scadenze passate ---
// Le scadenze con prossima_scadenza prima della data odierna vengono archiviate
// automaticamente con stato 'scaduta' (NON 'completata': non e' stato effettuato
// alcun versamento), così la sezione Scadenze mostra solo le scadenze da oggi
// in poi (es. contratti inseriti con decorrenza nel passato). Con il filtro
// "Archiviate" compaiono come "Scaduta" e possono essere ripristinate tra le
// scadenze da pagare.
async function autoCompleteScadenzePassate() {
    var oggi = toLocalDateStr(new Date());
    var daScadere = appData.scadenze.filter(function(s) {
        return s.stato === 'in-attesa' && s.prossima_scadenza && s.prossima_scadenza < oggi;
    });
    if (daScadere.length === 0) return;
    for (var i = 0; i < daScadere.length; i++) {
        var s = daScadere[i];
        var { error } = await db.from('scadenze').update({
            stato: 'scaduta',
            data_completamento: null
        }).eq('id', s.id);
        if (!error) {
            s.stato = 'scaduta';
            s.data_completamento = null;
        }
    }
    renderNotifications();
}

// --- Migrazione one-time dei vecchi record auto-completati ---
// La vecchia logica archiviava le scadenze passate come 'completata' con
// data_completamento uguale alla prossima_scadenza (l'utente non puo' aver
// inserito una data futura al completamento, quindi data_completamento ==
// prossima_scadenza significa archiviazione automatica). Questi record
// vengono convertiti in 'scaduta' una sola volta (flag in localStorage).
async function migrateScadenzeAutoCompletate() {
    if (localStorage.getItem('migrate_scadute_v1') === '1') return;
    var daMigrare = appData.scadenze.filter(function(s) {
        return isScadenzaCompletata(s) && s.data_completamento && s.prossima_scadenza &&
               s.data_completamento === s.prossima_scadenza;
    });
    for (var i = 0; i < daMigrare.length; i++) {
        var s = daMigrare[i];
        var { error } = await db.from('scadenze').update({
            stato: 'scaduta',
            data_completamento: null
        }).eq('id', s.id);
        if (!error) {
            s.stato = 'scaduta';
            s.data_completamento = null;
        }
    }
    localStorage.setItem('migrate_scadute_v1', '1');
}
var canoneRowCounter = 0;
function toggleCanoneCedolare(el) {
    if (!el) return;
    var row = el.closest('.canone-row');
    // Legge sempre lo stato della radio "Sì" della riga, indipendentemente da
    // quale radio (Sì o No) ha scatenato l'evento.
    var siEl = row.querySelector('.canone-cedolare-si');
    var active = !!(siEl && siEl.checked);
    var percentuale = row.querySelector('.canone-percentuale');
    var valoreAssoluto = row.querySelector('.canone-valore-assoluto');
    var aCaricoDi = row.querySelector('.canone-a-carico-di');
    [percentuale, valoreAssoluto].forEach(function(field) {
        if (!field) return;
        var group = field.closest('.form-group');
        if (active) {
            // Cedolare secca ATTIVA → percentuale e valore assoluto NON compilabili
            field.disabled = true;
            field.value = '';
            if (group) group.style.opacity = '0.4';
        } else {
            // Cedolare secca NON attiva → campi compilabili
            field.disabled = false;
            if (group) group.style.opacity = '1';
        }
    });
    // "A carico di" segue la stessa logica (a cedolare secca non c'è imposta di
    // registro) ma conserva la selezione: senza scelta resta il 50% predefinito.
    if (aCaricoDi) {
        aCaricoDi.disabled = active;
        var aCaricoGroup = aCaricoDi.closest('.form-group');
        if (aCaricoGroup) aCaricoGroup.style.opacity = active ? '0.4' : '1';
    }
}
// --- Copertura del periodo del contratto da parte dei canoni ---
// Restituisce un messaggio di avviso se i canoni non coprono l'intero
// periodo del contratto (dalla decorrenza alla scadenza): manca il primo
// canone all'inizio, l'ultimo non arriva alla scadenza, oppure c'è un buco
// tra due canoni consecutivi. Restituisce null se la copertura è completa.
// Se è stata inserita la data di scadenza rinnovo, la copertura richiesta
// arriva fino a quella data (stessa logica di getContrattoScadenzaEffettiva).
function getCanoniCoverageWarning() {
    var deco = document.getElementById('cf_decorrenza').value;
    var scad = document.getElementById('cf_scadenza').value;
    var scadRinnovoEl = document.getElementById('cf_scadenza_rinnovo');
    var scadRinnovo = scadRinnovoEl ? scadRinnovoEl.value : '';
    var scadEffettiva = scadRinnovo || scad;
    if (!deco || !scadEffettiva) return null; // senza le date del contratto non c'è verifica

    var rows = document.querySelectorAll('#canoniRowsContainer .canone-row');
    var canoni = [];
    rows.forEach(function(row) {
        var inizio = row.querySelector('.canone-data-inizio').value;
        var fine = row.querySelector('.canone-data-fine').value;
        if (inizio && fine) canoni.push({ inizio: inizio, fine: fine });
    });
    canoni.sort(function(a, b) { return a.inizio.localeCompare(b.inizio); });

    if (canoni.length === 0) {
        return 'Nessun canone inserito: aggiungi i canoni per coprire l\'intero periodo del contratto.';
    }

    if (canoni[0].inizio > deco) {
        return 'Il primo canone inizia il ' + formatDate(canoni[0].inizio) + ', ma la decorrenza del contratto è ' + formatDate(deco) + ': manca la copertura iniziale.';
    }
    var last = canoni[canoni.length - 1];
    if (last.fine < scadEffettiva) {
        var refLabel = scadRinnovo ? 'la scadenza rinnovo ' : 'la scadenza ';
        return 'L\'ultimo canone termina il ' + formatDate(last.fine) + ', ma ' + refLabel + 'del contratto è ' + formatDate(scadEffettiva) + ': manca la copertura finale.';
    }
    for (var i = 1; i < canoni.length; i++) {
        var attesa = addDaysToDateStr(canoni[i - 1].fine, 1);
        if (canoni[i].inizio > attesa) {
            return 'Manca la copertura tra il ' + formatDate(canoni[i - 1].fine) + ' e il ' + formatDate(canoni[i].inizio) + ': i canoni devono essere consecutivi.';
        }
    }
    return null;
}

// Mostra/nasconde il banner di avviso sotto la sezione Canoni Annuali
function updateCanoniCoverageWarning() {
    var el = document.getElementById('canoniCoverageWarning');
    if (!el) return;
    var msg = getCanoniCoverageWarning();
    if (msg) {
        el.textContent = msg;
        el.style.display = '';
    } else {
        el.textContent = '';
        el.style.display = 'none';
    }
}

// Rimuove una riga canone e aggiorna l'avviso di copertura
function removeCanoneRow(btn) {
    var row = btn.closest('.canone-row');
    if (row) row.remove();
    updateCanoniCoverageWarning();
}

function addCanoneRow(importo, dataInizio, dataFine, note, cedolare, percentuale, valoreAssoluto, aCaricoDi) {
    canoneRowCounter++;
    var container = document.getElementById('canoniRowsContainer');
    if (!container) return;
    var row = document.createElement('div');
    row.className = 'canone-row';
    var cedChecked = cedolare ? ' checked' : '';
    var cedNoChecked = cedolare ? '' : ' checked';
    // Soggetto su cui grava l'imposta di registro: Locatore, Conduttore o 50%
    // (50% = metà ciascuno, selezione predefinita)
    var aCaricoSel = getCanoneACaricoDiValue(aCaricoDi);
    var aCaricoOptions = CANONE_A_CARICO_DI_OPTIONS.map(function(o) {
        return '<option value="' + o.value + '"' + (o.value === aCaricoSel ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');
    row.innerHTML = `
        <div class="canone-header">
            <span class="canone-label"><i class="fas fa-euro-sign"></i> Canone ${canoneRowCounter}</span>
            <button type="button" class="btn btn-sm btn-outline canone-remove" onclick="removeCanoneRow(this)"><i class="fas fa-trash"></i></button>
        </div>
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Importo (EUR) <span class="req">*</span></label><input type="text" inputmode="decimal" class="canone-importo" value="${formatImportoInput(parseImporto(importo))}" required></div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>Data Inizio <span class="req">*</span></label><input type="date" class="canone-data-inizio" value="${dataInizio || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>Data Fine <span class="req">*</span></label><input type="date" class="canone-data-fine" value="${dataFine || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:100%;margin:0"><label>Cedolare Secca</label>
            <div class="radio-group" style="display:flex;gap:16px;margin-top:6px">
                <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" class="canone-cedolare-si" name="canone_cedolare_${canoneRowCounter}" value="true"${cedChecked} onchange="toggleCanoneCedolare(this)"> Sì</label>
                <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" class="canone-cedolare-no" name="canone_cedolare_${canoneRowCounter}" value="false"${cedNoChecked} onchange="toggleCanoneCedolare(this)"> No</label>
            </div>
        </div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>Percentuale (%) <span class="req">*</span></label><input type="number" class="canone-percentuale" value="${percentuale || ''}" min="0" max="100" step="0.01" required></div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>Valore Assoluto (EUR) <span class="req">*</span></label><input type="text" inputmode="decimal" class="canone-valore-assoluto" value="${formatImportoInput(parseImporto(valoreAssoluto))}" required></div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>A carico di</label><select class="canone-a-carico-di">${aCaricoOptions}</select></div>
    `;
    container.appendChild(row);
    // Applica il toggle iniziale in base alla cedolare secca scelta
    toggleCanoneCedolare(row.querySelector('.canone-cedolare-si'));

    // Inserendo la percentuale, il valore assoluto viene calcolato in automatico
    // (percentuale applicata al canone annuo della riga). Anche la modifica
    // dell'importo ricalcola il valore se la percentuale è già compilata.
    var pctInput = row.querySelector('.canone-percentuale');
    var importoInput = row.querySelector('.canone-importo');
    if (pctInput) {
        pctInput.addEventListener('input', function() { syncCanoneValoreAssoluto(pctInput); });
    }
    if (importoInput) {
        // Formattazione live con separatore delle migliaia (es. 1500 -> 1.500)
        importoInput.addEventListener('input', function() {
            formatImportoOnInput(importoInput);
            if (pctInput && parseFloat(pctInput.value) > 0) syncCanoneValoreAssoluto(pctInput);
        });
        // All'uscita dal campo l'importo viene formattato con ,00
        importoInput.addEventListener('blur', function() { formatImportoOnBlur(importoInput); });
    }
    var valAssBlur = row.querySelector('.canone-valore-assoluto');
    if (valAssBlur) {
        valAssBlur.addEventListener('input', function() { formatImportoOnInput(valAssBlur); });
        valAssBlur.addEventListener('blur', function() { formatImportoOnBlur(valAssBlur); });
    }
    // L'avviso di copertura si aggiorna quando cambiano le date del canone
    var dataInizioEl = row.querySelector('.canone-data-inizio');
    var dataFineEl = row.querySelector('.canone-data-fine');
    if (dataInizioEl) dataInizioEl.addEventListener('input', updateCanoniCoverageWarning);
    if (dataFineEl) dataFineEl.addEventListener('input', updateCanoniCoverageWarning);
    updateCanoniCoverageWarning();
}

// Quando si inserisce la percentuale di un canone, il valore assoluto
// (imposta di registro) viene ricalcolato in automatico sul canone annuo.
function syncCanoneValoreAssoluto(pctInput) {
    if (!pctInput) return;
    var row = pctInput.closest('.canone-row');
    if (!row) return;
    var importoEl = row.querySelector('.canone-importo');
    var valAssEl = row.querySelector('.canone-valore-assoluto');
    if (!importoEl || !valAssEl) return;
    var pct = parseFloat(pctInput.value);
    var importo = parseImporto(importoEl.value);
    if (isNaN(pct) || pct <= 0 || importo <= 0) return;
    valAssEl.value = formatImportoInput(Math.round((pct / 100) * importo * 100) / 100);
}

// --- Importi: parsing e formattazione italiana (virgola decimale, punto migliaia) ---
function parseImporto(str) {
    if (str == null) return 0;
    if (typeof str === 'number') return str;
    var s = String(str).trim();
    if (s === '') return 0;
    if (s.indexOf(',') !== -1) {
        // Virgola decimale: i punti sono separatori delle migliaia
        s = s.replace(/\./g, '').replace(',', '.');
    } else {
        // Senza virgola un punto può essere separatore migliaia (1.500) oppure
        // decimale (2.5, es. campo percentuale): lo rimuovo solo se seguito
        // esattamente da 3 cifre finali.
        s = s.replace(/\.(?=\d{3}(?!\d))/g, '');
    }
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
}
function formatImportoInput(n, keepZero) {
    if (n == null || isNaN(n)) return '';
    if (n === 0 && !keepZero) return '';
    var s = n.toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return parts.join(',');
}
function formatImportoOnBlur(el) {
    if (!el) return;
    if (el.value.trim() === '') return;
    el.value = formatImportoInput(parseImporto(el.value), true);
}

// Formattazione live mentre si digita: inserisce i punti come separatori
// delle migliaia (es. 1500 -> 1.500, 1500000 -> 1.500.000) mantenendo la
// posizione del cursore. La virgola resta il separatore decimale (max 2 cifre).
function formatImportoOnInput(el) {
    if (!el) return;
    var val = el.value;
    var caret = el.selectionStart;

    // Cifre presenti prima del cursore nel valore originale
    var digitsBefore = 0;
    for (var i = 0; i < caret && i < val.length; i++) {
        if (/\d/.test(val[i])) digitsBefore++;
    }
    var cursoreDopoVirgola = caret > 0 && val[caret - 1] === ',';

    // Normalizza: solo cifre e una sola virgola
    var raw = val.replace(/[^\d,]/g, '');
    var commaIdx = raw.indexOf(',');
    var intRaw = commaIdx === -1 ? raw : raw.slice(0, commaIdx);
    var decRaw = commaIdx === -1 ? '' : raw.slice(commaIdx + 1).replace(/[^\d]/g, '').slice(0, 2);

    var intFmt = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    var formatted = commaIdx === -1 ? intFmt : intFmt + ',' + decRaw;
    el.value = formatted;

    // Ripristina il cursore dopo lo stesso numero di cifre
    var newCaret = 0, seen = 0;
    while (newCaret < formatted.length && seen < digitsBefore) {
        if (/\d/.test(formatted[newCaret])) seen++;
        newCaret++;
    }
    if (digitsBefore >= intRaw.length + decRaw.length) {
        newCaret = formatted.length;
    } else if (cursoreDopoVirgola) {
        newCaret = formatted.indexOf(',') + 1;
    }
    try { el.setSelectionRange(newCaret, newCaret); } catch (e) {}
}

// --- CF Autocomplete ---
function setupCfAutocomplete(inputEl, rowEl, opts) {
    opts = opts || {};
    // Disabilita i suggerimenti nativi del browser (es. Firefox) che si
    // sovrappongono a quelli del programma.
    inputEl.setAttribute('autocomplete', 'off');
    var suggestionsEl = document.createElement('div');
    suggestionsEl.className = 'cf-suggestions';
    inputEl.parentNode.style.position = 'relative';
    inputEl.parentNode.appendChild(suggestionsEl);

    inputEl.addEventListener('input', function() {
        var val = inputEl.value.trim().toUpperCase();
        if (val.length < 1) { suggestionsEl.classList.remove('show'); return; }
        // Tipo del soggetto: fisso (opts.tipo), calcolato da chi apre la
        // finestra (opts.getTipo, usato da marchi e deleghe) oppure letto
        // dal selettore Persona Fisica / Azienda presente nella riga.
        var tipoSel = opts.tipo || 'pf';
        if (typeof opts.getTipo === 'function') {
            tipoSel = opts.getTipo();
        } else if (!opts.tipo) {
            var radioChecked = rowEl.querySelector('input[type="radio"]:checked');
            if (radioChecked) tipoSel = radioChecked.value;
        }
        var isAzienda = (tipoSel === 'azienda');
        var seen = {};
        var matches = [];
        appData.persone.forEach(function(p) {
            if (p.codice_fiscale && p.codice_fiscale.toUpperCase().indexOf(val) === 0 && !seen[p.codice_fiscale]) {
                // Filtra per tipo: pf = ha nome/cognome, azienda = ha ragione_sociale.
                // Con opts.tipo = 'tutti' (Nuova Delega) non si filtra: servono
                // sia le persone fisiche sia le aziende.
                if (tipoSel !== 'tutti') {
                    if (isAzienda) {
                        if (!p.ragione_sociale) return;
                    } else {
                        if (!p.nome && !p.cognome) return;
                    }
                }
                seen[p.codice_fiscale] = true;
                matches.push(p);
            }
        });
        // Suggerimenti in ordine alfabetico per il NOME mostrato sotto il CF
        // (cognome + nome per le persone fisiche, ragione sociale per le aziende)
        matches.sort(function(a, b) {
            var la = a.nome ? ((a.cognome || '') + ' ' + (a.nome || '')) : (a.ragione_sociale || '');
            var lb = b.nome ? ((b.cognome || '') + ' ' + (b.nome || '')) : (b.ragione_sociale || '');
            return la.localeCompare(lb, 'it', { sensitivity: 'base' });
        });
        if (matches.length === 0) { suggestionsEl.classList.remove('show'); return; }
        suggestionsEl.innerHTML = matches.map(function(p, i) {
            var label = p.nome ? (p.cognome + ' ' + p.nome) : (p.ragione_sociale || '-');
            return '<div class="cf-suggestion-item" data-idx="' + i + '"><div class="cf-suggestion-cf">' + p.codice_fiscale + '</div><div class="cf-suggestion-name">' + label + '</div></div>';
        }).join('');
        suggestionsEl.classList.add('show');

        suggestionsEl.querySelectorAll('.cf-suggestion-item').forEach(function(item, i) {
            item.addEventListener('click', function() {
                var p = matches[i];
                inputEl.value = p.codice_fiscale || '';
                suggestionsEl.classList.remove('show');
                if (rowEl.classList.contains('locatore-row')) {
                    var isAzienda = !!(p.ragione_sociale && !p.nome);
                    var tipoRadio = rowEl.querySelector('input[name*="cf_loc_tipo"][value="' + (isAzienda ? 'azienda' : 'pf') + '"]');
                    if (tipoRadio) { tipoRadio.checked = true; toggleLocatoreType(isAzienda ? 'azienda' : 'pf', rowEl); }
                    var rsEl = rowEl.querySelector('.loc-rs');
                    var cogEl = rowEl.querySelector('.loc-cognome');
                    var nomEl = rowEl.querySelector('.loc-nome');
                    if (rsEl) rsEl.value = p.ragione_sociale || '';
                    if (cogEl) cogEl.value = p.cognome || '';
                    if (nomEl) nomEl.value = p.nome || '';
                } else if (rowEl.classList.contains('conduttore-row')) {
                    var isAzienda2 = !!(p.ragione_sociale && !p.nome);
                    var tipoRadio2 = rowEl.querySelector('input[name*="cf_cond_tipo"][value="' + (isAzienda2 ? 'azienda' : 'pf') + '"]');
                    if (tipoRadio2) { tipoRadio2.checked = true; toggleConduttoreType(isAzienda2 ? 'azienda' : 'pf', rowEl); }
                    var rsEl2 = rowEl.querySelector('.cond-rs');
                    var cogEl2 = rowEl.querySelector('.cond-cognome');
                    var nomEl2 = rowEl.querySelector('.cond-nome');
                    if (rsEl2) rsEl2.value = p.ragione_sociale || '';
                    if (cogEl2) cogEl2.value = p.cognome || '';
                    if (nomEl2) nomEl2.value = p.nome || '';
                }
                if (opts.onPick) opts.onPick(p);
            });
        });
    });

    inputEl.addEventListener('blur', function() {
        setTimeout(function() { suggestionsEl.classList.remove('show'); }, 200);
    });
}

// --- Ordinamento indirizzi ---
// I suggerimenti degli indirizzi vengono ordinati in base al nome della
// strada, ignorando il tipo iniziale (Via, Piazza, Corso, ...): così
// "Via Torino 12" e "Piazza Maggiore 5" compaiono ordinati per "Torino"
// e "Maggiore".
var STREET_PREFIX_RE = /^(via|viale|piazza|piazzale|corso|vicolo|vico|largo|borgo|strada|contrada|salita|calle|galleria|piazzetta|rotonda|lungomare|lungolago)\s+/i;
function indirizzoSortLabel(s) {
    return String(s == null ? '' : s).replace(STREET_PREFIX_RE, '').trim();
}

// --- Cascata dati catastali ---
// Foglio, particella e sub identificano univocamente un immobile: ogni campo
// viene proposto solo tra i valori compatibili con quelli già inseriti negli
// ALTRI due campi, qualunque sia l'ordine di compilazione (es. con particella e
// sub già inseriti, i fogli proposti sono solo quelli di un immobile con quella
// particella e quel sub). Un valore vuoto non restringe la ricerca.
function sameCatastale(a, b) {
    return String(a == null ? '' : a).trim().toLowerCase() === String(b == null ? '' : b).trim().toLowerCase();
}
var CATASTALI_KEYS = ['foglio', 'particella', 'sub'];
function catastaleCompatibile(imm, fieldKey, valori) {
    // Il campo che si sta digitando viene ignorato: si guardano solo gli altri.
    if (CATASTALI_KEYS.indexOf(fieldKey) === -1) return true;
    return CATASTALI_KEYS.every(function(k) {
        if (k === fieldKey) return true;
        var v = valori[k];
        if (!v) return true;
        return sameCatastale(imm[k], v);
    });
}

// --- Immobile Suggestions nel form contratto (stessa logica dei campi persona) ---
// Digitando in Indirizzo/Città/Foglio/Particella/Sub compaiono i valori degli
// immobili già presenti; la scelta compila l'intero blocco immobile.
function setupImmobileSuggestions(inputEl, fieldKey, rowEl) {
    inputEl.parentNode.style.position = 'relative';
    function fillRow(imm, key) {
        if (!rowEl) return;
        var el = rowEl.querySelector('.imm-' + key);
        if (el) el.value = imm[key] || '';
    }
    function rowVal(key) {
        if (!rowEl) return '';
        var el = rowEl.querySelector('.imm-' + key);
        return el ? String(el.value || '').trim() : '';
    }
    function fillImmobile(imm) {
        ['indirizzo', 'citta', 'foglio', 'particella', 'sub'].forEach(function(k) { fillRow(imm, k); });
    }
    // Scegliendo una città si compila solo il campo Città: gli altri campi
    // dell'immobile (indirizzo, foglio, particella, sub) restano invariati.
    var onPickImmobile = fieldKey === 'citta' ? function(imm) { fillRow(imm, 'citta'); } : fillImmobile;
    // In Foglio/Particella/Sub ogni suggerimento è un singolo immobile: se più
    // immobili hanno lo stesso foglio (o particella o sub) compaiono TUTTI,
    // ognuno con il proprio indirizzo e i suoi dati catastali. Su Indirizzo e
    // Città resta invece un solo suggerimento per valore (una Città una volta
    // sola). Il filtro in cascata sugli altri campi catastali non cambia.
    var opts = {};
    if (CATASTALI_KEYS.indexOf(fieldKey) !== -1) {
        opts.dedupeKey = function(item) {
            var i = (item && item.data) ? item.data : {};
            // I record identici (stesso indirizzo, città, dati catastali e APE)
            // vengono mostrati una volta sola: gli altri immobili restano distinti.
            return ['indirizzo', 'citta', 'foglio', 'particella', 'sub', 'ape'].map(function(k) {
                return String(i[k] == null ? '' : i[k]).trim().toLowerCase();
            }).join('|');
        };
    } else if (fieldKey === 'indirizzo') {
        // Per il campo indirizzo ordina per nome della strada (senza il tipo iniziale)
        opts.sortLabel = indirizzoSortLabel;
    }
    setupFilterAutocomplete(inputEl, function() {
        var out = [];
        // Ogni campo catastale si filtra con i valori già inseriti negli altri
        // campi della riga, in qualunque ordine siano stati compilati.
        var valoriCatastali = { foglio: rowVal('foglio'), particella: rowVal('particella'), sub: rowVal('sub') };
        appData.immobili.forEach(function(imm) {
            if (!catastaleCompatibile(imm, fieldKey, valoriCatastali)) return;
            var v = imm[fieldKey];
            if (v == null || String(v).trim() === '') return;
            var label = String(v).trim();
            var cad = [imm.foglio ? ('Fg.' + imm.foglio) : '', imm.particella ? ('Part.' + imm.particella) : '', imm.sub ? ('Sub ' + imm.sub) : ''].filter(Boolean).join(' - ');
            var ind = imm.indirizzo ? imm.indirizzo : '';
            var cit = imm.citta ? imm.citta : '';
            var sub = ind + (ind && cit ? ', ' : '') + cit;
            if (sub && cad) sub += ' · ' + cad;
            if (!sub) sub = cad;
            // Nel campo Città i suggerimenti mostrano solo il nome della città,
            // senza indirizzo e dati catastali dell'immobile sotto.
            if (fieldKey === 'citta') sub = '';
            out.push({ label: label, sub: sub, data: imm });
        });
        return out;
    }, onPickImmobile, opts);
}

// --- Locatore / Conduttore Row Helpers ---
// Prefisso dei campi del soggetto, ricavato dalla classe della riga
// (loc- / cond-) oppure dall'id del form (dl_ / mk_ / pf_).
function prefissoCampiSoggetto(inputEl) {
    var cl = String(inputEl.className || '');
    // Righe locatore/conduttore del contratto (classi loc-* e cond-*)
    if (cl.indexOf('loc-cognome') >= 0 || cl.indexOf('loc-nome') >= 0 || cl.indexOf('loc-rs') >= 0) return 'loc-';
    if (cl.indexOf('cond-cognome') >= 0 || cl.indexOf('cond-nome') >= 0 || cl.indexOf('cond-rs') >= 0) return 'cond-';
    // Form delega, marchio, persona, verifica antiriciclaggio e firma
    // digitale (id dl_*, mk_*, pf_*, vf_*, sf_*)
    var m = /^(dl|mk|pf|vf|sf)_(cognome|nome|rs)$/.exec(inputEl.id || '');
    return m ? m[1] + '_' : '';
}

// Alla scelta di un suggerimento compila anche gli altri campi dello stesso
// soggetto (cognome, nome, ragione sociale e codice fiscale) e imposta il
// tipo Persona Fisica / Azienda, così la scheda resta coerente.
function compilaCampiSoggettoDaPersona(inputEl, p) {
    var scope = inputEl.closest('.locatore-row, .conduttore-row, form') || document;
    var prefisso = prefissoCampiSoggetto(inputEl);
    var campo = function(nome) {
        if (!prefisso) return null;
        return prefisso.slice(-1) === '-'
            ? scope.querySelector('.' + prefisso + nome)
            : document.getElementById(prefisso + nome);
    };
    var cog = campo('cognome'), nom = campo('nome'), rs = campo('rs'), cf = campo('cf');
    if (cog) cog.value = p.cognome || '';
    if (nom) nom.value = p.nome || '';
    if (rs) rs.value = p.ragione_sociale || '';
    if (cf) cf.value = p.codice_fiscale || '';

    var isAz = !!(p.ragione_sociale && !p.nome);
    var tipo = isAz ? 'azienda' : 'pf';
    if (scope.classList && scope.classList.contains('locatore-row')) {
        var rLoc = scope.querySelector('input[name^="cf_loc_tipo"][value="' + tipo + '"]');
        if (rLoc) { rLoc.checked = true; toggleLocatoreType(tipo, scope); }
    } else if (scope.classList && scope.classList.contains('conduttore-row')) {
        var rCond = scope.querySelector('input[name^="cf_cond_tipo"][value="' + tipo + '"]');
        if (rCond) { rCond.checked = true; toggleConduttoreType(tipo, scope); }
    } else if (document.getElementById('delegaForm') && document.getElementById('delegaForm').contains(inputEl)) {
        var rDl = document.querySelector('input[name="dl_tipo"][value="' + tipo + '"]');
        if (rDl) rDl.checked = true;
        toggleDelegaType(tipo);
    } else if (document.getElementById('marchioForm') && document.getElementById('marchioForm').contains(inputEl)) {
        var rMk = document.querySelector('input[name="mk_tipo"][value="' + tipo + '"]');
        if (rMk) rMk.checked = true;
        toggleMarchioType(tipo);
    } else if (document.getElementById('verificaForm') && document.getElementById('verificaForm').contains(inputEl)) {
        var rVf = document.querySelector('input[name="vf_tipo"][value="' + tipo + '"]');
        if (rVf) rVf.checked = true;
        toggleVerificaType(tipo);
    }
}

// Suggerimenti campo-per-campo: ogni proposta mostra il valore digitato con
// sotto il nome completo e il codice fiscale; alla scelta si compilano tutti
// i campi del soggetto (cognome, nome, ragione sociale, codice fiscale).
function setupPersonFieldAutocomplete(inputEl, fieldKey) {
    if (!inputEl) return;
    inputEl.setAttribute('autocomplete', 'off');
    inputEl.parentNode.style.position = 'relative';
    setupFilterAutocomplete(inputEl, function() {
        var out = [];
        appData.persone.forEach(function(p) {
            var v = p[fieldKey];
            if (v == null) return;
            var label = String(v).trim();
            if (!label) return;
            var parti = [];
            var completo = getPersonaLabelShort(p);
            if (completo && completo !== label) parti.push(completo);
            if (p.codice_fiscale) parti.push('CF: ' + p.codice_fiscale);
            out.push({ label: label, sub: parti.join(' · '), data: p });
        });
        return out;
    }, function(p) {
        compilaCampiSoggettoDaPersona(inputEl, p);
    }, {
        dedupeKey: function(item) { return item.data.id; }
        // L'ordinamento predefinito è alfabetico sul valore proposto; a
        // parità la tendina usa il nome completo mostrato sotto.
    });
}

// --- Immobile Row Helpers (piu' immobili per contratto) ---
// Ogni riga e' indipendente (stessa logica di locatori/conduttori): si puo'
// aggiungere un immobile con "Aggiungi Immobile" ed eliminarlo con il cestino.
// Una riga completamente vuota viene ignorata al salvataggio.
var immobileRowCounter = 0;
function addImmobileRow(immobile) {
    immobileRowCounter++;
    var container = document.getElementById('immobiliRowsContainer');
    if (!container) return;
    var idx = immobileRowCounter;
    var m = immobile || {};
    var row = document.createElement('div');
    row.className = 'immobile-row';
    row.style.cssText = 'padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:8px;position:relative';
    row.innerHTML = `
        <button type="button" class="btn btn-sm btn-outline" style="position:absolute;top:8px;right:8px;color:var(--danger);z-index:5" onclick="this.closest('.immobile-row').remove()"><i class="fas fa-trash"></i></button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;padding-right:44px">
        <div class="form-group" style="flex:1;min-width:80px;margin:0"><label>Foglio <span class="req">*</span></label><input type="text" class="imm-foglio" value="${m.foglio || ''}" style="max-width:100px"></div>
        <div class="form-group" style="flex:1;min-width:80px;margin:0"><label>Particella <span class="req">*</span></label><input type="text" class="imm-particella" value="${m.particella || ''}" style="max-width:100px"></div>
        <div class="form-group" style="flex:1;min-width:80px;margin:0"><label>Sub <span class="req">*</span></label><input type="text" class="imm-sub" value="${m.sub || ''}" style="max-width:100px"></div>
        <div class="form-group" style="flex:1;min-width:130px;margin:0"><label>APE</label>
        <div class="radio-group" style="display:flex;gap:16px;margin-top:6px">
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_imm_ape_${idx}" value="true"${m.ape ? ' checked' : ''}> Sì</label>
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_imm_ape_${idx}" value="false"${m.ape ? '' : ' checked'}> No</label>
        </div></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <div class="form-group" style="flex:2;min-width:180px;margin:0"><label>Indirizzo <span class="req">*</span></label><input type="text" class="imm-indirizzo" value="${m.indirizzo || ''}"></div>
        <div class="form-group" style="flex:1;min-width:140px;margin:0"><label>Città <span class="req">*</span></label><input type="text" class="imm-citta" value="${m.citta || ''}"></div>
        </div>
    `;
    container.appendChild(row);
    // Campi di testo della riga inclusi nel toggle maiuscolo/minuscolo
    setupContrattoCaseFields(row);
    // Suggerimenti degli immobili gia' presenti (la scelta compila la sola riga)
    ['indirizzo', 'citta', 'foglio', 'particella', 'sub'].forEach(function(f) {
        var el = row.querySelector('.imm-' + f);
        if (el) setupImmobileSuggestions(el, f, row);
    });
}

var locatoreRowCounter = 0;
function addLocatoreRow(persona, isEdit, rel) {
    locatoreRowCounter++;
    var container = document.getElementById('locatoriRowsContainer');
    if (!container) return;
    var idx = locatoreRowCounter;
    var p = persona || {};
    rel = rel || {};
    var locTipo = (p.ragione_sociale && !p.nome) ? 'azienda' : 'pf';
    var cfReadonly = isEdit ? 'readonly style="background:var(--border-light);cursor:not-allowed"' : '';
    // Date del legame locatore-contratto:
    // - in modifica si usano i valori salvati (se presenti)
    // - in creazione si precompilano con le date del contratto (modificabili)
    var rowDeco = '', rowChius = '', decoUserSet = '', chiusUserSet = '';
    if (isEdit) {
        rowDeco = rel.data_decorrenza || '';
        rowChius = rel.data_chiusura || '';
        // La data della riga è considerata scelta dall'utente solo se diversa
        // da quella del contratto: se coincide (o manca) è stata compilata in
        // automatico e continua a seguire il contratto quando questo cambia.
        if (rowDeco && rowDeco !== (document.getElementById('cf_decorrenza') || {}).value) decoUserSet = ' data-user-set="1"';
        if (rowChius && rowChius !== (document.getElementById('cf_chiusura') || {}).value) chiusUserSet = ' data-user-set="1"';
    } else {
        var cfd = document.getElementById('cf_decorrenza');
        var cfc = document.getElementById('cf_chiusura');
        rowDeco = cfd ? cfd.value : '';
        rowChius = cfc ? cfc.value : '';
    }
    var row = document.createElement('div');
    row.className = 'locatore-row';
    row.style.cssText = 'padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:8px;position:relative';
    row.innerHTML = `
        <button type="button" class="btn btn-sm btn-outline" style="position:absolute;top:8px;right:8px;color:var(--danger)" onclick="this.closest('.locatore-row').remove()"><i class="fas fa-trash"></i></button>
        <div class="form-group full" style="margin-bottom:8px"><label>Tipo</label>
        <div class="radio-group" style="display:flex;gap:16px;margin-top:6px">
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_loc_tipo_${idx}" value="pf" ${(locTipo==='pf')?'checked':''} onchange="toggleLocatoreType(this.value, this.closest('.locatore-row'))"> Persona Fisica</label>
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_loc_tipo_${idx}" value="azienda" ${(locTipo==='azienda')?'checked':''} onchange="toggleLocatoreType(this.value, this.closest('.locatore-row'))"> Azienda</label>
        </div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Codice Fiscale <span class="req">*</span></label><input type="text" class="loc-cf" value="${p.codice_fiscale || ''}" ${cfReadonly} required></div>
        <div class="form-group" style="flex:1;min-width:140px;margin:0"><label>Ragione Sociale <span class="req">*</span></label><input type="text" class="loc-rs" value="${p.ragione_sociale || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Cognome <span class="req">*</span></label><input type="text" class="loc-cognome" value="${p.cognome || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Nome <span class="req">*</span></label><input type="text" class="loc-nome" value="${p.nome || ''}" required></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <div class="form-group" style="flex:1;min-width:150px;margin:0"><label>Data Decorrenza</label><input type="date" class="loc-data-decorrenza" value="${rowDeco}"${decoUserSet}></div>
        <div class="form-group" style="flex:1;min-width:150px;margin:0"><label>Data Chiusura</label><input type="date" class="loc-data-chiusura" value="${rowChius}"${chiusUserSet}></div>
        </div>
    `;
    container.appendChild(row);
    // Campi di testo della riga inclusi nel toggle maiuscolo/minuscolo
    setupContrattoCaseFields(row);
    // Applica lo stato (disabled + opacità) in base al tipo selezionato (PF / Azienda)
    toggleLocatoreType(locTipo, row);
    // Una data compilata manualmente dall'utente non viene più sovrascritta
    row.querySelectorAll('input[type="date"]').forEach(function(el) {
        el.addEventListener('input', function() { el.dataset.userSet = '1'; });
    });
    var cfInput = row.querySelector('.loc-cf');
    if (cfInput && !isEdit) setupCfAutocomplete(cfInput, row);
    // Suggerimenti campo-per-campo (stessa logica della finestra Cerca Contratto)
    setupPersonFieldAutocomplete(row.querySelector('.loc-nome'), 'nome');
    setupPersonFieldAutocomplete(row.querySelector('.loc-cognome'), 'cognome');
    setupPersonFieldAutocomplete(row.querySelector('.loc-rs'), 'ragione_sociale');
}


var conduttoreRowCounter = 0;
function addConduttoreRow(persona, isEdit, rel) {
    conduttoreRowCounter++;
    var container = document.getElementById('conduttoriRowsContainer');
    if (!container) return;
    var idx = conduttoreRowCounter;
    var p = persona || {};
    rel = rel || {};
    var condTipo = (p.ragione_sociale && !p.nome) ? 'azienda' : 'pf';
    var cfReadonly = isEdit ? 'readonly style="background:var(--border-light);cursor:not-allowed"' : '';
    // Date del legame conduttore-contratto (stessa logica dei locatori)
    var rowDeco = '', rowChius = '', decoUserSet = '', chiusUserSet = '';
    if (isEdit) {
        rowDeco = rel.data_decorrenza || '';
        rowChius = rel.data_chiusura || '';
        // La data della riga è considerata scelta dall'utente solo se diversa
        // da quella del contratto: se coincide (o manca) è stata compilata in
        // automatico e continua a seguire il contratto quando questo cambia.
        if (rowDeco && rowDeco !== (document.getElementById('cf_decorrenza') || {}).value) decoUserSet = ' data-user-set="1"';
        if (rowChius && rowChius !== (document.getElementById('cf_chiusura') || {}).value) chiusUserSet = ' data-user-set="1"';
    } else {
        var cfd = document.getElementById('cf_decorrenza');
        var cfc = document.getElementById('cf_chiusura');
        rowDeco = cfd ? cfd.value : '';
        rowChius = cfc ? cfc.value : '';
    }
    var row = document.createElement('div');
    row.className = 'conduttore-row';
    row.style.cssText = 'padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:8px;position:relative';
    row.innerHTML = `
        <button type="button" class="btn btn-sm btn-outline" style="position:absolute;top:8px;right:8px;color:var(--danger)" onclick="this.closest('.conduttore-row').remove()"><i class="fas fa-trash"></i></button>
        <div class="form-group full" style="margin-bottom:8px"><label>Tipo</label>
        <div class="radio-group" style="display:flex;gap:16px;margin-top:6px">
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_cond_tipo_${idx}" value="pf" ${(condTipo==='pf')?'checked':''} onchange="toggleConduttoreType(this.value, this.closest('.conduttore-row'))"> Persona Fisica</label>
        <label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="cf_cond_tipo_${idx}" value="azienda" ${(condTipo==='azienda')?'checked':''} onchange="toggleConduttoreType(this.value, this.closest('.conduttore-row'))"> Azienda</label>
        </div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Codice Fiscale <span class="req">*</span></label><input type="text" class="cond-cf" value="${p.codice_fiscale || ''}" ${cfReadonly} required></div>
        <div class="form-group" style="flex:1;min-width:140px;margin:0"><label>Ragione Sociale <span class="req">*</span></label><input type="text" class="cond-rs" value="${p.ragione_sociale || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Cognome <span class="req">*</span></label><input type="text" class="cond-cognome" value="${p.cognome || ''}" required></div>
        <div class="form-group" style="flex:1;min-width:120px;margin:0"><label>Nome <span class="req">*</span></label><input type="text" class="cond-nome" value="${p.nome || ''}" required></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <div class="form-group" style="flex:1;min-width:150px;margin:0"><label>Data Decorrenza</label><input type="date" class="cond-data-decorrenza" value="${rowDeco}"${decoUserSet}></div>
        <div class="form-group" style="flex:1;min-width:150px;margin:0"><label>Data Chiusura</label><input type="date" class="cond-data-chiusura" value="${rowChius}"${chiusUserSet}></div>
        </div>
    `;
    container.appendChild(row);
    // Campi di testo della riga inclusi nel toggle maiuscolo/minuscolo
    setupContrattoCaseFields(row);
    // Applica lo stato (disabled + opacità) in base al tipo selezionato (PF / Azienda)
    toggleConduttoreType(condTipo, row);
    // Una data compilata manualmente dall'utente non viene più sovrascritta
    row.querySelectorAll('input[type="date"]').forEach(function(el) {
        el.addEventListener('input', function() { el.dataset.userSet = '1'; });
    });
    var cfInput = row.querySelector('.cond-cf');
    if (cfInput && !isEdit) setupCfAutocomplete(cfInput, row);
    // Suggerimenti campo-per-campo (stessa logica della finestra Cerca Contratto)
    setupPersonFieldAutocomplete(row.querySelector('.cond-nome'), 'nome');
    setupPersonFieldAutocomplete(row.querySelector('.cond-cognome'), 'cognome');
    setupPersonFieldAutocomplete(row.querySelector('.cond-rs'), 'ragione_sociale');
}

// --- Sincronizza le date di locatori/conduttori con quelle del contratto ---
// La decorrenza e la chiusura di ogni riga vengono riempite in automatico con
// quelle del contratto, ma restano modificabili: se l'utente compila il campo
// a mano (data-user-set), il suo valore non viene sovrascritto.
function syncPersonaDateFields() {
    var decoVal = document.getElementById('cf_decorrenza') ? document.getElementById('cf_decorrenza').value : '';
    var chiusVal = document.getElementById('cf_chiusura') ? document.getElementById('cf_chiusura').value : '';
    document.querySelectorAll('.loc-data-decorrenza, .cond-data-decorrenza').forEach(function(el) {
        if (!el.dataset.userSet) el.value = decoVal;
    });
    document.querySelectorAll('.loc-data-chiusura, .cond-data-chiusura').forEach(function(el) {
        if (!el.dataset.userSet) el.value = chiusVal;
    });
}

// --- Toggle globale maiuscolo/minuscolo per i modali ---
// Un solo pulsante accanto al titolo della finestra: premuto scrive tutti i
// campi di testo del modale in MAIUSCOLO, premuto di nuovo in minuscolo.
// Preferenza salvata: la modalità maiuscolo/minuscolo scelta con il pulsante
// viene ricordata tra un'apertura del form e l'altra (e tra le sessioni).
var contrattoCaseMode = 'lower';
try {
    var savedCaseMode = localStorage.getItem('contrattoCaseMode');
    if (savedCaseMode === 'upper' || savedCaseMode === 'lower') contrattoCaseMode = savedCaseMode;
} catch (e) {}

// Marca i campi di testo e le aree di testo della finestra: sono quelli
// convertiti dal pulsante. Vale per tutti i modali (contratto, promemoria,
// deleghe, marchi, persone, immobili...). I campi con data-case-skip
// restano come sono (es. la conferma "CONFERMA" del modale elimina).
function setupContrattoCaseFields(container) {
    if (!container) return;
    container.querySelectorAll('input[type="text"], textarea').forEach(function(input) {
        if (input.dataset.caseFieldDone) return;
        if (input.hasAttribute('data-case-skip')) return;
        input.dataset.caseFieldDone = '1';
        input.classList.add('case-field');
    });
}

function updateCaseToggleBtn() {
    var btn = document.getElementById('caseToggleBtn');
    if (!btn) return;
    var label = btn.querySelector('.case-toggle-label') || btn;
    label.textContent = contrattoCaseMode === 'upper' ? 'A' : 'a';
    btn.classList.toggle('active', contrattoCaseMode === 'upper');
    btn.title = contrattoCaseMode === 'upper' ? 'Passa a minuscolo' : 'Passa a maiuscolo';
}

function applyContrattoCase() {
    document.querySelectorAll('#modalBody .case-field').forEach(function(input) {
        input.value = contrattoCaseMode === 'upper' ? input.value.toUpperCase() : input.value.toLowerCase();
    });
}

function toggleContrattoCase() {
    contrattoCaseMode = contrattoCaseMode === 'upper' ? 'lower' : 'upper';
    try { localStorage.setItem('contrattoCaseMode', contrattoCaseMode); } catch (e) {}
    updateCaseToggleBtn();
    applyContrattoCase();
}

// Collega il pulsante accanto al titolo del modale
var caseToggleBtnEl = document.getElementById('caseToggleBtn');
if (caseToggleBtnEl) {
    caseToggleBtnEl.addEventListener('click', toggleContrattoCase);
}

// Applica maiuscolo/minuscolo in tempo reale mentre si digita
document.addEventListener('input', function(e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains('case-field')) return;
    if (contrattoCaseMode !== 'upper' && contrattoCaseMode !== 'lower') return;
    var start = t.selectionStart, end = t.selectionEnd;
    var nv = contrattoCaseMode === 'upper' ? t.value.toUpperCase() : t.value.toLowerCase();
    if (nv !== t.value) {
        t.value = nv;
        try { t.setSelectionRange(start, end); } catch (err) {}
    }
});

// --- Scadenza effettiva del contratto ---
// Se è stata impostata una data di rinnovo (in fase di modifica), questa
// diventa la nuova scadenza; altrimenti si usa la data_scadenza originale.
function getContrattoScadenzaEffettiva(c) {
    return c.data_scadenza_rinnovo || c.data_scadenza;
}

// --- Calculate contract status ---
function calcContrattoStato(c) {
    if (c.data_chiusura) return 'chiuso';
    var d = daysUntil(getContrattoScadenzaEffettiva(c));
    if (d <= 0) return 'scaduto';
    return 'attivo';
}



// --- Helper: formatta data come YYYY-MM-DD nel fuso orario locale ---
function toLocalDateStr(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
}

// --- Helper: aggiunge giorni a una data 'YYYY-MM-DD' (senza problemi di fuso) ---
function addDaysToDateStr(dateStr, days) {
    if (!dateStr) return null;
    var d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return toLocalDateStr(d);
}

// --- Data di pagamento MOSTRATA nella lista Scadenze ---
// Il calcolo memorizzato resta quello del database (prossima_scadenza =
// decorrenza + 1 anno + 30 giorni): nella lista Scadenze si mostra il giorno
// PRIMA della scadenza effettiva (es. scadenza 11/11 -> mostrata 10/11).
// Questa e' anche la data di RIFERIMENTO delle notifiche di pagamento (vedi
// getScadenzaNotifica): il conto alla rovescia della campanella conta fino a
// questa data, come la colonna "Prossima Scadenza" e il Modello F24.
// I badge di urgenza della lista continuano invece a usare la data reale del
// database (getScadenzaUrgenza).
function getScadenzaDataMostrata(s) {
    if (!s || !s.prossima_scadenza) return null;
    return addDaysToDateStr(s.prossima_scadenza, -1);
}

// --- Data Loading ---
async function loadAllData() {
    try {
        var results = await Promise.all([
            db.from('anagrafica_persona').select('*'),
            db.from('immobili').select('*'),
            db.from('contratti').select('*'),
            db.from('scadenze').select('*'),
            db.from('canoni_annuali').select('*'),
            db.from('contratto_locatori').select('*'),
            db.from('contratto_conduttori').select('*'),
            db.from('contratto_immobili').select('*'),
            db.from('deleghe').select('*'),
            db.from('marchi').select('*'),
            db.from('promemoria').select('*'),
            db.from('verifiche_antiriciclaggio').select('*'),
            db.from('servizi_firma').select('*')
        ]);
        // Se una delle letture iniziali e' fallita non ha senso proseguire
        // con tabelle vuote: mostriamo subito il motivo (es. pagina aperta
        // su un server che non espone il backend, o MySQL non raggiungibile).
        for (var ri = 0; ri < results.length; ri++) {
            if (results[ri].error) {
                console.error('Errore caricamento dati:', results[ri].error);
                showToast('Errore nel caricamento dei dati: ' + (results[ri].error.message || 'errore sconosciuto'), 'error', 12000);
                return;
            }
        }
        var persone = results[0], immobili = results[1], contratti = results[2],
            scadenze = results[3], canoni = results[4], locRel = results[5], condRel = results[6],
            immRel = results[7], deleghe = results[8], marchi = results[9],
            promemoria = results[10], verifiche = results[11], serviziFirma = results[12];
        appData.persone = persone.data || [];
        appData.immobili = immobili.data || [];
        appData.contratti = contratti.data || [];
        appData.scadenze = scadenze.data || [];
        appData.canoni_annuali = canoni.data || [];
        appData.contratto_locatori = locRel.data || [];
        appData.contratto_conduttori = condRel.data || [];
        appData.contratto_immobili = immRel.data || [];
        appData.deleghe = deleghe.data || [];
        appData.marchi = marchi.data || [];
        appData.promemoria = promemoria.data || [];
        appData.verifiche = verifiche.data || [];
        appData.servizi_firma = serviziFirma.data || [];

        // Backfill: per ogni contratto crea la scadenza di ogni canone senza
        // cedolare secca che manca (es. contratti creati prima di questa
        // logica, come quelli con più canoni che mostravano una sola scadenza).
        for (var ci = 0; ci < appData.contratti.length; ci++) {
            var c = appData.contratti[ci];
            await syncScadenzePerCanoni(c.id, getCanoniByContratto(c.id), c.data_decorrenza);
        }
        // Migrazione one-time: i vecchi record auto-archiviati come
        // 'completata' diventano 'scaduta'.
        await migrateScadenzeAutoCompletate();
        // Le scadenze con data nel passato vengono archiviate automaticamente
        // come scadute: la sezione mostra solo le scadenze da oggi in poi.
        await autoCompleteScadenzePassate();
    } catch (e) {
        console.error('Errore caricamento dati:', e);
        showToast('Errore nel caricamento dei dati', 'error');
    }
}

// --- Navigation ---
// Titolo della schermata: "[Titolo sezione] - [Nome voce]", ricavato dal
// titolo del gruppo del menu laterale e dalla voce attiva. Aggiorna sia
// l'intestazione della pagina sia il titolo della scheda del browser.
// Menu laterale a tendina: apre o chiude una sezione (Contratti, Deleghe,
// Marchi). Le voci della sezione sono visibili solo quando è aperta.
function setNavGroupOpen(group, apri) {
    if (!group) return;
    if (apri) group.classList.add('open');
    else group.classList.remove('open');
    var btn = group.querySelector('.nav-group-title');
    if (btn) btn.setAttribute('aria-expanded', apri ? 'true' : 'false');
}

// Clic sul titolo di una sezione: apre la sezione (chiudendo le altre) e porta
// sulla prima voce del suo menu (es. Antiriciclaggio -> Verifiche).
function toggleNavGroup(btn) {
    var group = btn.closest('.nav-group');
    if (!group) return;
    document.querySelectorAll('.sidebar-nav .nav-group').forEach(function(g) {
        if (g !== group) setNavGroupOpen(g, false);
    });
    setNavGroupOpen(group, true);
    var primaVoce = group.querySelector('.nav-group-items .nav-item[data-page]');
    var pagina = primaVoce ? primaVoce.getAttribute('data-page') : '';
    if (pagina) navigateTo(pagina);
}

function aggiornaTitoloSezione(page) {
    var voce = document.querySelector('.nav-item[data-page="' + page + '"]');
    if (!voce) return;
    // Titolo della sezione = titolo del gruppo del menu che contiene la voce
    // (es. "Contratti di Locazione"); le voci fuori dai gruppi
    // (es. "Generale") usano solo il proprio nome.
    var gruppo = voce.closest('.nav-group');
    // La tendina della voce attiva si apre da sola (le altre si chiudono)
    if (gruppo) {
        document.querySelectorAll('.sidebar-nav .nav-group').forEach(function(g) {
            setNavGroupOpen(g, g === gruppo);
        });
    } else {
        // Le voci fuori dai gruppi (Generale, Promemoria) chiudono tutte le
        // tendine: il menu non resta aperto sulla sezione lasciata.
        document.querySelectorAll('.sidebar-nav .nav-group').forEach(function(g) {
            setNavGroupOpen(g, false);
        });
    }
    var sezione = gruppo ? gruppo.querySelector('.nav-group-title') : null;
    var nome = voce.querySelector('span');
    var nomeSezione = sezione ? sezione.textContent.trim() : '';
    var nomeVoce = nome ? nome.textContent.trim() : '';
    // Il nome della sezione va sempre in maiuscolo, quello della voce resta
    // com'è: "ANTIRICICLAGGIO - Verifiche", "CONTRATTI DI LOCAZIONE -
    // Scadenze". Anche quando la voce si chiama come la sezione il titolo
    // completo si ripete: "DELEGHE - Deleghe", "MARCHI - Marchi". Le voci
    // fuori dai gruppi (Generale, Promemoria, Firma digitale) sono scritte
    // tutte in maiuscolo, come nel menu.
    var titolo;
    if (nomeSezione && nomeVoce) {
        titolo = nomeSezione.toUpperCase() + ' - ' + nomeVoce;
    } else {
        titolo = (nomeVoce || nomeSezione).toUpperCase();
    }
    var h1 = document.querySelector('#page-' + page + ' .page-header h1');
    if (h1) h1.textContent = titolo;
    document.title = titolo;
}

function navigateTo(page) {
    document.querySelectorAll('.page').forEach(function(p) { p.classList.remove('active'); });
    document.querySelectorAll('.nav-item').forEach(function(n) { n.classList.remove('active'); });
    var pe = document.getElementById('page-' + page);
    var ne = document.querySelector('[data-page="' + page + '"]');
    if (pe) pe.classList.add('active');
    if (ne) ne.classList.add('active');
    closeSidebar();
    aggiornaTitoloSezione(page);
    // La finestra di dettaglio si vede solo nella pagina Generale
    aggiornaVisibilitaDettaglio(page);
    // Rientrando nella voce "Elenco" dei servizi di firma la tendina torna
    // sempre su "Elenco completo": il filtro scelto prima non resta attivo
    // quando si cambia sezione e poi si torna qui.
    if (page === 'firma-digitale') {
        var filtroFirma = document.getElementById('filterFirmaSezione');
        if (filtroFirma) filtroFirma.value = '';
    }
    refreshPage(page);
}
// Colonna "Note" dei promemoria: dice se l'utente ha scritto qualcosa nelle
// note (Sì) oppure no (No). Le altre scadenze della pagina Generale mostrano
// un trattino, perché non hanno note.
function promemoriaCellaNote(note) {
    if (note == null || !String(note).trim()) {
        return '<span class="nota-no">No</span>';
    }
    return '<span class="nota-si"><i class="fas fa-check"></i> Sì</span>';
}

// --- Pagina Generale: tutte le scadenze ---
// Raccoglie in un'unica lista le scadenze di pagamento ancora da saldare, la
// scadenza dei contratti non chiusi e non ancora scaduti, le tre date delle
// deleghe, le date della Firma Digitale, la scadenza dei marchi e quelle delle
// verifiche antiriciclaggio
// dell'elenco della pagina Scadenze antiriciclaggio (anche quelle con la data
// già passata; le verifiche finite nell'archivio non entrano), più i
// promemoria ancora da fare con una data non ancora scaduta. Le scadenze di
// pagamento scadute o completate, i contratti scaduti, le deleghe scadute, i
// marchi scaduti e i promemoria scaduti non entrano nell'elenco: sono voci
// già chiuse, che restano nelle rispettive pagine. I promemoria fatti e
// quelli senza data stanno nella tabella qui sotto (vedi
// renderGeneralePromemoria). L'ordine è per data, dalla più imminente alla
// meno imminente, e a parità di data per nominativi.
// Snapshot della vista (ordine incluso): lo usa l'esportazione Excel per
// riprodurre la tabella a video.
var ultimaVistaGenerale = null;

function renderGeneraleScadenze() {
    var tbody = document.getElementById('generaleScadenzeTableBody');
    if (!tbody) return;

    var items = [];

    // Scadenze di pagamento: solo quelle ancora da saldare e non ancora
    // scadute. Le completate e le archiviate come scadute non sono più da
    // tenere d'occhio, cosi' come quelle con la data ormai passata; cedolare
    // secca e date oltre il termine del contratto non prevedono versamenti.
    (appData.scadenze || []).forEach(function(s) {
        if (!s.prossima_scadenza) return;
        if (isScadenzaArchiviata(s)) return;
        if (isScadenzaCedolare(s) || isScadenzaOltreTermine(s)) return;
        var data = getScadenzaDataMostrata(s);
        if (!data) return;
        if (daysUntil(data) < 0) return;
        var c = getContrattoById(s.contratto_id);
        var locPag = c ? getLocatoriCognomeNomeLabel(c.id) : '';
        var condPag = c ? getConduttoriCognomeNomeLabel(c.id) : '';
        var parti = c ? condPag + ' / ' + locPag : '';
        items.push({
            key: 'pag:' + s.id,
            data: data,
            tipo: 'Pagamento',
            icon: 'fa-euro-sign',
            // Colonna Soggetti: prima i locatori, poi i conduttori
            nominativi: ([locPag, condPag].filter(Boolean).join(' / ')) || '-',
            // Colonna Dettaglio: contratto e importo
            dettaglioInfo: (c ? (c.identificativo || 'Contratto #' + c.id) : 'Contratto #' + s.contratto_id) +
                (s.importo != null ? ' · ' + formatCurrency(s.importo) : ''),
            dettaglio: (c ? c.identificativo : 'Contratto #' + s.contratto_id) +
                (parti ? ' · ' + parti : '') +
                (s.importo != null ? ' · ' + formatCurrency(s.importo) : ''),
            campi: [
                { label: 'Contratto', value: c ? (c.identificativo || 'Contratto #' + c.id) : 'Contratto #' + s.contratto_id },
                { label: 'Locatori', value: locPag || '-' },
                { label: 'Conduttori', value: condPag || '-' },
                { label: 'Importo', value: s.importo != null ? formatCurrency(s.importo) : '-' }
            ]
        });
    });

    // Scadenza dei contratti non chiusi e non ancora scaduti (data di rinnovo
    // se presente).
    (appData.contratti || []).forEach(function(c) {
        if (c.data_chiusura) return;
        if (calcContrattoStato(c) === 'scaduto') return;
        var data = getContrattoScadenzaEffettiva(c);
        if (!data) return;
        items.push({
            key: 'contr:' + c.id,
            data: String(data).slice(0, 10),
            tipo: 'Contratto',
            icon: 'fa-file-contract',
            nominativi: ([getLocatoriCognomeNomeLabel(c.id), getConduttoriCognomeNomeLabel(c.id)].filter(Boolean).join(' / ')) || '-',
            dettaglioInfo: c.identificativo || 'Contratto #' + c.id,
            dettaglio: (c.identificativo || 'Contratto #' + c.id) + ' · ' +
                getLocatoriCognomeNomeLabel(c.id) + ' / ' + getConduttoriCognomeNomeLabel(c.id),
            campi: [
                { label: 'Identificativo', value: c.identificativo || 'Contratto #' + c.id },
                { label: 'Locatori', value: getLocatoriCognomeNomeLabel(c.id) || '-' },
                { label: 'Conduttori', value: getConduttoriCognomeNomeLabel(c.id) || '-' },
                { label: 'Decorrenza', value: formatDate(c.data_decorrenza) },
                { label: 'Scadenza contratto', value: formatDate(c.data_scadenza) },
                { label: 'Scadenza rinnovo', value: c.data_scadenza_rinnovo ? formatDate(c.data_scadenza_rinnovo) : '–' }
            ]
        });
    });

    // Le tre date delle deleghe, solo se non ancora passate.
    var TIPI_DELEGA = [
        { campo: 'data_scadenza_delega_unica', label: 'Delega Unica' },
        { campo: 'data_scadenza_cassetto_fiscale', label: 'Cassetto Fiscale' },
        { campo: 'data_scadenza_fatture_corrispettivi', label: 'Fatture e Corrispettivi' }
    ];
    (appData.deleghe || []).forEach(function(d) {
        TIPI_DELEGA.forEach(function(t) {
            var data = d[t.campo];
            if (!data) return;
            if (daysUntil(String(data).slice(0, 10)) < 0) return;
            items.push({
                key: 'delega:' + d.id + ':' + t.campo,
                data: String(data).slice(0, 10),
                tipo: 'Delega',
                icon: 'fa-file-signature',
                nominativi: getDelegaLabel(d) || '-',
                dettaglioInfo: t.label,
                dettaglio: t.label + ' · ' + getDelegaLabel(d),
                campi: [
                    { label: 'Tipo delega', value: t.label },
                    { label: 'Soggetto', value: getDelegaLabel(d) },
                    { label: 'Codice Fiscale', value: d.codice_fiscale || '-' }
                ]
            });
        });
    });

    // Scadenze della Firma Digitale (Scadenza Firma e Restituzione): una voce
    // per ogni data impostata e non ancora passata.
    var TIPI_SCADENZA_FIRMA = [
        { campo: 'firma_data_scadenza', label: 'Scadenza Firma' },
        { campo: 'firma_data_restituzione', label: 'Restituzione' }
    ];
    (appData.servizi_firma || []).forEach(function(s) {
        TIPI_SCADENZA_FIRMA.forEach(function(t) {
            var data = s[t.campo];
            if (!data) return;
            data = String(data).slice(0, 10);
            if (daysUntil(data) < 0) return;
            items.push({
                key: 'firma:' + s.id + ':' + t.campo,
                data: data,
                tipo: 'Firma Digitale',
                icon: 'fa-signature',
                nominativi: getServizioFirmaLabel(s) || '-',
                dettaglioInfo: t.label,
                dettaglio: t.label + ' · ' + getServizioFirmaLabel(s),
                campi: [
                    { label: 'Tipo scadenza', value: t.label },
                    { label: 'Soggetto', value: getServizioFirmaLabel(s) },
                    { label: 'Codice Fiscale', value: s.codice_fiscale || '-' }
                ]
            });
        });
    });

    // Scadenza dei marchi, solo se non ancora passata.
    (appData.marchi || []).forEach(function(m) {
        if (!m.data_scadenza) return;
        if (daysUntil(String(m.data_scadenza).slice(0, 10)) < 0) return;
        items.push({
            key: 'marchio:' + m.id,
            data: String(m.data_scadenza).slice(0, 10),
            tipo: 'Marchio',
            icon: 'fa-registered',
            nominativi: getMarchioLabel(m) || '-',
            dettaglioInfo: m.numero_identificativo ? 'N. ' + m.numero_identificativo : '-',
            dettaglio: (m.numero_identificativo ? 'N. ' + m.numero_identificativo + ' · ' : '') + getMarchioLabel(m),
            campi: [
                { label: 'Numero identificativo', value: m.numero_identificativo || '-' },
                { label: 'Soggetto', value: getMarchioLabel(m) },
                { label: 'Codice Fiscale', value: m.codice_fiscale || '-' }
            ]
        });
    });

    // Scadenze delle verifiche antiriciclaggio: tutte quelle dell'elenco della
    // pagina Scadenze antiriciclaggio (le verifiche con la data del monitoraggio
    // già passata stanno nell'archivio e non entrano). Anche le verifiche con la
    // data già passata restano nella lista, come nella pagina Scadenze, senza
    // evidenziazione rossa.
    (appData.verifiche || []).forEach(function(v) {
        if (isVerificaInArchivio(v)) return;
        var data = getVerificaDataScadenza(v);
        if (!data) return;
        var tipoScadenza = getVerificaTipoScadenzaLabel(v);
        // Nel Generale il Dettaglio mostra il codice fascicolo e il tipo di
        // scadenza (prossima verifica oppure fine monitoraggio).
        var fascicolo = v.codice_fascicolo || '-';
        var dettaglioVerifica = fascicolo + (tipoScadenza ? ' · ' + tipoScadenza : '');
        items.push({
            key: 'verifica:' + v.id,
            data: data,
            tipo: 'Antiriciclaggio',
            icon: 'fa-user-shield',
            nominativi: getVerificaLabel(v) || '-',
            dettaglioInfo: dettaglioVerifica,
            dettaglio: dettaglioVerifica,
            campi: [
                { label: 'Soggetto', value: getVerificaLabel(v) || '-' },
                { label: 'Codice Fascicolo', value: v.codice_fascicolo || '-' },
                { label: 'Tipo scadenza', value: tipoScadenza },
                { label: 'Prossima verifica', value: v.data_prossima_verifica ? formatDate(v.data_prossima_verifica) : '–' },
                { label: 'Fine monitoraggio', value: v.data_fine_monitoraggio ? formatDate(v.data_fine_monitoraggio) : '–' }
            ]
        });
    });

    // Promemoria: nella lista datata restano solo quelli ancora da fare e con
    // una data non ancora passata. I promemoria fatti e quelli senza data
    // stanno nella tabella "Promemoria fatti e senza scadenza", più sotto.
    (appData.promemoria || []).forEach(function(p) {
        if (!p.data_scadenza) return;
        if (p.fatto) return;
        var data = String(p.data_scadenza).slice(0, 10);
        // Promemoria scaduto: la data è ormai passata, non è più una scadenza
        // da tenere d'occhio.
        if (daysUntil(data) < 0) return;
        items.push({
            key: 'prom:' + p.id,
            data: data,
            tipo: 'Promemoria',
            icon: 'fa-bell',
            nominativi: '-',
            dettaglioInfo: p.descrizione || 'Promemoria #' + p.id,
            dettaglio: p.descrizione || 'Promemoria #' + p.id,
            nota: p.note || '',
            campi: [
                { label: 'Descrizione', value: p.descrizione || 'Promemoria #' + p.id }
            ]
        });
    });

    items.forEach(function(it) { it.giorni = daysUntil(it.data); });
    // Ordine: prima per data, dalla più imminente alla meno imminente; a
    // parità di data per nominativi.
    items.sort(function(a, b) {
        var cmp = a.data.localeCompare(b.data);
        if (cmp !== 0) return cmp;
        return String(a.nominativi || '').localeCompare(String(b.nominativi || ''), 'it');
    });

    // Snapshot della vista appena calcolata (ordine incluso)
    ultimaVistaGenerale = { items: items };

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="fas fa-calendar"></i><p>Nessuna scadenza presente</p></div></td></tr>';
        return;
    }

    var html = items.map(function(it) {
        // Evidenziazione gialla per le scadenze vicine (entro 15 giorni);
        // le date già passate restano senza colore, con l'icona di pericolo
        // accanto alla data (oggi succede alle scadenze antiriciclaggio).
        var rowCls = it.giorni >= 0 && it.giorni <= 15 ? ' class="alert-in-scadenza"' : '';
        return '<tr' + rowCls + '>' +
            '<td><strong>' + it.nominativi + '</strong></td>' +
            '<td>' + (it.giorni < 0 ? iconaScaduto('Data scaduta') + ' ' : '') + formatDate(it.data) + '</td>' +
            '<td><i class="fas ' + it.icon + '"></i> ' + it.tipo + '</td>' +
            '<td>' + it.dettaglioInfo + '</td>' +
            '<td>' + (it.tipo === 'Promemoria' ? promemoriaCellaNote(it.nota) : '-') + '</td>' +
            '</tr>';
    }).join('');

    tbody.innerHTML = html;
}

// --- Pagina Generale: promemoria fatti, scaduti e senza scadenza ---
// Elenco della finestra in basso della pagina Generale: raccoglie i promemoria
// che non sono più scadenze da tenere d'occhio, cioè quelli con "Fatto"
// attivo, quelli ancora da fare con la data ormai passata (scaduti, segnalati
// dall'icona di pericolo) e quelli senza data di scadenza. I fatti stanno sempre
// in cima, poi gli scaduti, poi quelli senza data; dentro ogni gruppo l'ordine
// è alfabetico per descrizione (anche i fatti senza data stanno nel gruppo
// dei fatti).
var ultimaVistaGeneralePromemoria = null;

function renderGeneralePromemoria() {
    var fatti = [];
    var scaduti = [];
    var senzaData = [];
    (appData.promemoria || []).forEach(function(p) {
        var riga = {
            key: 'prom:' + p.id,
            dettaglio: p.descrizione || 'Promemoria #' + p.id,
            data: p.data_scadenza ? String(p.data_scadenza).slice(0, 10) : null,
            nota: p.note || ''
        };
        if (p.fatto) {
            fatti.push(riga);
        } else if (!riga.data) {
            // Senza data di scadenza non è una scadenza: i promemoria da fare
            // con una data futura stanno nella tabella "Tutte le scadenze".
            senzaData.push(riga);
        } else if (daysUntil(riga.data) < 0) {
            // Scaduto: non compare più tra le scadenze, ma resta qui in rosso
            // finché non viene segnato come fatto.
            scaduti.push(riga);
        }
    });

    // Dentro ogni gruppo (fatti, scaduti, senza scadenza) l'ordine è
    // alfabetico per descrizione.
    var perDescrizione = function(a, b) { return a.dettaglio.localeCompare(b.dettaglio, 'it'); };
    fatti.sort(perDescrizione);
    scaduti.sort(perDescrizione);
    senzaData.sort(perDescrizione);

    var righe = fatti.map(function(r) { return { riga: r, stato: 'fatto' }; })
        .concat(scaduti.map(function(r) { return { riga: r, stato: 'scaduto' }; }))
        .concat(senzaData.map(function(r) { return { riga: r, stato: 'senza' }; }));

    // Snapshot della vista (ordine incluso): lo usa l'esportazione Excel
    ultimaVistaGeneralePromemoria = { righe: righe };

    // L'elenco sta nella finestra in basso della pagina Generale
    if (paginaAttiva() === 'generale') {
        renderDettaglioPromemoria('Promemoria fatti, scaduti e senza scadenza',
            ['Descrizione', 'Data', 'Stato', 'Note'],
            righe.map(rigaPromemoriaGeneraleHtml),
            'Nessun promemoria fatto, scaduto o senza scadenza');
    }
}

// Riga condivisa dalla tabella "Promemoria fatti, scaduti e senza scadenza" e
// dalla finestra in basso del Generale: descrizione, data, stato e note.
function rigaPromemoriaGeneraleHtml(r) {
    // Solo i fatti hanno la riga colorata (verde): gli scaduti non sono più
    // evidenziati in rosso, portano l'icona di pericolo accanto alla
    // descrizione.
    var rowCls = r.stato === 'fatto' ? ' class="promemoria-fatto"' : '';
    var statoCell = r.stato === 'fatto'
        ? '<span class="promemoria-ok"><i class="fas fa-check"></i> OK</span>'
        : r.stato === 'scaduto'
            ? 'Scaduto'
            : 'Senza scadenza';
    return '<tr' + rowCls + '>' +
        '<td>' + r.riga.dettaglio + (r.stato === 'scaduto' ? ' ' + iconaScaduto() : '') + '</td>' +
        '<td>' + (r.riga.data ? '<strong>' + formatDate(r.riga.data) + '</strong>' : '-') + '</td>' +
        '<td>' + statoCell + '</td>' +
        '<td>' + promemoriaCellaNote(r.riga.nota) + '</td>' +
        '</tr>';
}

// --- Finestra in basso (Generale e Promemoria) ---
// Finestra ancorata in basso con l'altezza regolabile trascinando il grip in
// alto: mostra l'elenco dei promemoria che non stanno più nell'elenco
// principale della pagina (quelli con "Fatto" attivo, quelli scaduti e quelli
// senza data). Si vede solo nelle pagine Generale e Promemoria.
var DETTAGLIO_ALTEZZA_DEFAULT = 340;
var DETTAGLIO_ALTEZZA_MIN = 150;

function getDettaglioPanelElements() {
    return {
        panel: document.getElementById('dettaglioPanel'),
        title: document.getElementById('dettaglioPanelTitle'),
        body: document.getElementById('dettaglioPanelBody')
    };
}

// Pagina che si sta vedendo, ricavata dalla sezione attiva (es. "generale")
function paginaAttiva() {
    var p = document.querySelector('.page.active');
    return p && p.id.indexOf('page-') === 0 ? p.id.slice(5) : '';
}

// Disegna l'elenco nella finestra: titolo, intestazioni delle colonne, righe
// già pronte in HTML e messaggio da mostrare quando l'elenco è vuoto.
function renderDettaglioPromemoria(titolo, colonne, righeHtml, vuoto) {
    var el = getDettaglioPanelElements();
    if (!el.body) return;
    if (el.title) el.title.textContent = titolo;
    var righe = righeHtml || [];
    // Il padding sta sul wrapper interno, non sul corpo che scorre: con il
    // padding sul contenitore le righe scorrono nella sua fascia di padding e
    // si vedono sopra l'intestazione sticky della tabella (riga delle colonne
    // sovrapposta ai promemoria). Così l'intestazione resta incollata al bordo
    // della finestra e le righe le passano pulite sotto.
    if (righe.length === 0) {
        el.body.innerHTML = '<div class="dettaglio-panel-scroll"><div class="empty-state"><i class="fas fa-bell"></i><p>' + vuoto + '</p></div></div>';
    } else {
        el.body.innerHTML = '<div class="dettaglio-panel-scroll"><table class="data-table"><thead><tr>' +
            colonne.map(function(c) { return '<th>' + c + '</th>'; }).join('') +
            '</tr></thead><tbody>' + righe.join('') + '</tbody></table></div>';
    }
    el.body.scrollTop = 0;
    // Di default la finestra si alza quanto basta per mostrare tutte le righe.
    adattaAltezzaDettaglio();
}

// Altezza della finestra: si adatta all'elenco, così tutte le righe si vedono
// senza scorrere. Se l'elenco è più alto dello schermo la finestra si ferma
// poco sotto il bordo in alto. Si ricalcola a ogni apertura del programma e
// a ogni cambio di pagina, sia in Generale sia in Promemoria.
var DETTAGLIO_MARGINE_TOP = 60;

function adattaAltezzaDettaglio() {
    var el = getDettaglioPanelElements();
    if (!el.panel || !el.body) return;
    if (el.panel.hidden) return;
    if (el.panel.classList.contains('dragging')) return;
    var grip = document.getElementById('dettaglioGrip');
    var header = el.panel.querySelector('.dettaglio-panel-header');
    var scroll = el.body.querySelector('.dettaglio-panel-scroll');
    var h = (grip ? grip.offsetHeight : 0) + (header ? header.offsetHeight : 0);
    h += scroll ? scroll.offsetHeight : el.body.scrollHeight;
    h += 2; // bordi superiore e inferiore
    var max = Math.max(DETTAGLIO_ALTEZZA_MIN, window.innerHeight - DETTAGLIO_MARGINE_TOP);
    h = Math.min(max, Math.max(DETTAGLIO_ALTEZZA_MIN, h));
    el.panel.style.height = h + 'px';
    aggiornaSpazioFinestra();
}

// Spazio in fondo alla pagina: segue l'altezza della finestra, così le ultime
// righe degli elenchi non restano coperte.
function aggiornaSpazioFinestra() {
    var el = getDettaglioPanelElements();
    if (!el.panel) return;
    var h = parseInt(el.panel.style.height, 10) || el.panel.offsetHeight || DETTAGLIO_ALTEZZA_DEFAULT;
    document.documentElement.style.setProperty('--finestra-altezza', h + 'px');
}

// La finestra si vede solo nelle pagine Generale e Promemoria
function aggiornaVisibilitaDettaglio(page) {
    var el = getDettaglioPanelElements();
    if (!el.panel) return;
    el.panel.hidden = !(page === 'generale' || page === 'promemoria');
    adattaAltezzaDettaglio();
}

function initDettaglioGenerale() {
    var el = getDettaglioPanelElements();
    var grip = document.getElementById('dettaglioGrip');
    if (!el.panel || !el.body) return;

    // A ogni avvio del programma l'altezza riparte da zero: la finestra si
    // alza quanto basta per mostrare tutte le righe.
    try { localStorage.removeItem('altezzaDettaglioGenerale'); } catch (err) {}
    el.panel.style.height = '';

    // La finestra si vede nelle pagine Generale e Promemoria; l'elenco lo
    // disegnano renderGeneralePromemoria e renderPromemoriaFatti.
    aggiornaVisibilitaDettaglio(paginaAttiva());
    aggiornaSpazioFinestra();

    // Segue l'altezza dello schermo
    window.addEventListener('resize', adattaAltezzaDettaglio);

    // Grip in alto: trascinando verso l'alto la finestra cresce
    if (grip) {
        var attivo = false;
        var startY = 0;
        var startH = 0;
        var altezza = 0;

        grip.addEventListener('pointerdown', function(e) {
            if (e.button) return;
            e.preventDefault();
            attivo = true;
            startY = e.clientY;
            startH = el.panel.offsetHeight;
            altezza = startH;
            el.panel.classList.add('dragging');
            document.body.classList.add('tabella-resize');
            if (grip.setPointerCapture) {
                try { grip.setPointerCapture(e.pointerId); } catch (err) {}
            }
        });

        grip.addEventListener('pointermove', function(e) {
            if (!attivo) return;
            e.preventDefault();
            var max = Math.max(DETTAGLIO_ALTEZZA_MIN, window.innerHeight - 60);
            altezza = Math.min(max, Math.max(DETTAGLIO_ALTEZZA_MIN, startH + (startY - e.clientY)));
            el.panel.style.height = altezza + 'px';
            aggiornaSpazioFinestra();
        });

        function fineTrascinamento() {
            if (!attivo) return;
            attivo = false;
            el.panel.classList.remove('dragging');
            document.body.classList.remove('tabella-resize');
            try { localStorage.setItem('altezzaDettaglioGenerale', String(Math.round(altezza))); } catch (err) {}
        }

        grip.addEventListener('pointerup', fineTrascinamento);
        grip.addEventListener('pointercancel', fineTrascinamento);

        // Doppio clic sul grip: torna all'altezza automatica (quella che
        // mostra tutte le righe)
        grip.addEventListener('dblclick', function() {
            try { localStorage.removeItem('altezzaDettaglioGenerale'); } catch (err) {}
            adattaAltezzaDettaglio();
        });
    }
}

// --- Pagina Generale: tutte le scadenze ---
// La schermata "Generale" mostra l'elenco di tutte le scadenze (pagamenti,
// contratti, deleghe, marchi e promemoria da fare); i promemoria fatti,
// scaduti e senza scadenza stanno nella finestra in basso.
function renderGenerale() {
    renderGeneraleScadenze();
    renderGeneralePromemoria();
}

// Mostra/nasconde un elenco della pagina Generale dalla freccia accanto al
// titolo della sezione. Lo stato resta finché la pagina non viene ricaricata.
function toggleGeneraleSection(btn) {
    var target = document.getElementById(btn.getAttribute('data-target'));
    if (!target) return;
    var mostra = target.hidden;
    target.hidden = !mostra;
    btn.setAttribute('aria-expanded', mostra ? 'true' : 'false');
    var label = btn.getAttribute('data-label') || 'elenco';
    btn.title = (mostra ? 'Nascondi ' : 'Mostra ') + label;
    // Il grip per l'altezza segue la tabella: se la tabella è nascosta, sparisce
    // anche il grip.
    var grip = document.querySelector('.table-resizer[data-resize-target="' + btn.getAttribute('data-target') + '"]');
    if (grip) grip.hidden = !mostra;
}

// --- Altezza regolabile delle tabelle ---
// Il grip sotto una tabella permette di allungarla o accorciarla trascinando
// (mouse o dito): l'altezza scelta viene applicata alla tabella, le righe in
// più scorrono al suo interno e l'intestazione resta ferma in alto. L'altezza
// resta memorizzata nel browser; il doppio clic sul grip riporta la tabella
// all'altezza naturale.
var TABELLA_ALTEZZA_MIN = 120;

function tabellaAltezzaMassima() {
    return Math.max(TABELLA_ALTEZZA_MIN, window.innerHeight - 80);
}

function applicaAltezzaTabella(container, altezza) {
    if (!container) return;
    if (!altezza) {
        container.style.height = '';
        container.classList.remove('table-container-fissa');
        return;
    }
    container.style.height = altezza + 'px';
    container.classList.add('table-container-fissa');
}

function initTabellaRidimensionabile(targetId, storageKey) {
    var container = document.getElementById(targetId);
    var grip = document.querySelector('.table-resizer[data-resize-target="' + targetId + '"]');
    if (!container || !grip) return;

    var salvata = parseInt(localStorage.getItem(storageKey), 10);
    if (salvata > 0) applicaAltezzaTabella(container, salvata);

    var attivo = false;
    var startY = 0;
    var startH = 0;
    var altezza = 0;

    grip.addEventListener('pointerdown', function(e) {
        if (e.button) return;
        e.preventDefault();
        attivo = true;
        startY = e.clientY;
        startH = container.offsetHeight;
        altezza = startH;
        container.style.height = startH + 'px';
        container.classList.add('table-container-fissa');
        grip.classList.add('dragging');
        document.body.classList.add('tabella-resize');
        if (grip.setPointerCapture) {
            try { grip.setPointerCapture(e.pointerId); } catch (err) {}
        }
    });

    grip.addEventListener('pointermove', function(e) {
        if (!attivo) return;
        e.preventDefault();
        altezza = Math.min(tabellaAltezzaMassima(), Math.max(TABELLA_ALTEZZA_MIN, startH + (e.clientY - startY)));
        container.style.height = altezza + 'px';
    });

    function fineTrascinamento() {
        if (!attivo) return;
        attivo = false;
        grip.classList.remove('dragging');
        document.body.classList.remove('tabella-resize');
        try { localStorage.setItem(storageKey, String(Math.round(altezza))); } catch (err) {}
    }

    grip.addEventListener('pointerup', fineTrascinamento);
    grip.addEventListener('pointercancel', fineTrascinamento);

    grip.addEventListener('dblclick', function() {
        applicaAltezzaTabella(container, 0);
        try { localStorage.removeItem(storageKey); } catch (err) {}
    });
}

// --- Deleghe ---
// Ordinamento dell'elenco deleghe: alfabetico per Cognome (ragione sociale
// per le aziende), poi Ragione Sociale e Nome, con persone fisiche e
// aziende mescolate (stessa regola di marchi e contratti).
function ordinaDeleghePerLista(list) {
    return (list || []).slice().sort(function(a, b) {
        return confrontaChiaviSoggetto(chiaveOrdinamentoSoggetto(a), chiaveOrdinamentoSoggetto(b));
    });
}

// Scadenza più imminente della delega: tra le tre date inserite si usa la
// prima ancora da raggiungere (oggi o futura); se sono tutte passate si usa
// la più recente, cioè quella scaduta per ultima.
function getDelegaScadenzaImminente(d) {
    var date = [
        d.data_scadenza_delega_unica,
        d.data_scadenza_cassetto_fiscale,
        d.data_scadenza_fatture_corrispettivi
    ].map(function(x) { return x ? String(x).slice(0, 10) : ''; })
        .filter(Boolean)
        .sort();
    if (date.length === 0) return '';
    var oggi = toLocalDateStr(new Date());
    for (var i = 0; i < date.length; i++) {
        if (date[i] >= oggi) return date[i];
    }
    return date[date.length - 1];
}

// Elenco deleghe nella pagina Deleghe
function renderDeleghe() {
    var tbody = document.getElementById('delegheTableBody');
    if (!tbody) return;
    var list = ordinaDeleghePerLista(appData.deleghe);
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="table-empty-cell">Nessuna delega presente</td></tr>';
        return;
    }
    tbody.innerHTML = list.map(function(d) {
        // Colonna Scadenza: la più imminente tra le tre date della delega
        var scadenza = getDelegaScadenzaImminente(d);
        // Colonna Delegante: ragione sociale per le aziende, nome e cognome
        // per i privati (stessa etichetta usata nelle altre pagine)
        return '<tr><td><strong>' + getDelegaLabel(d) + '</strong></td>' +
            '<td>' + (scadenza ? formatDate(scadenza) : '-') + '</td>' +
            '<td><div class="td-actions">' +
            '<button type="button" data-action="view-delega" data-id="' + d.id + '" title="Visualizza"><i class="fas fa-eye"></i></button>' +
            '<button type="button" data-action="edit-delega" data-id="' + d.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
            '<button type="button" class="danger" data-action="delete-delega" data-id="' + d.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
            '</div></td></tr>';
    }).join('');
}

// ============================================
// SCHEDA GIÀ ESISTENTE (Deleghe, Antiriciclaggio, Firma)
// ============================================
// Quando si compila una scheda si controlla subito se ne esiste già una con
// gli stessi dati (codice fiscale, cognome e nome oppure ragione sociale).
// In quel caso il form mostra un avviso di pericolo e blocca il salvataggio.

// Codice fiscale usato per il confronto: maiuscolo, senza spazi e simboli.
function chiaveCodiceFiscale(cf) {
    return String(cf == null ? '' : cf).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Testo per il confronto di nomi e ragioni sociali: senza spazi in più e
// senza differenze tra maiuscole e minuscole.
function chiaveTestoScheda(x) {
    return String(x == null ? '' : x).trim().replace(/\s+/g, ' ').toLowerCase();
}

// Cerca una scheda con gli stessi dati nella sezione indicata ('deleghe',
// 'verifiche' oppure 'servizi_firma'). idEscluso è la scheda che si sta
// modificando, che non deve risultare un doppione di sé stessa.
function trovaSchedaDuplicata(sezione, dati, idEscluso) {
    var lista = sezione === 'deleghe' ? appData.deleghe
        : sezione === 'verifiche' ? appData.verifiche
        : appData.servizi_firma;
    dati = dati || {};
    var cf = chiaveCodiceFiscale(dati.codice_fiscale);
    var rag = chiaveTestoScheda(dati.ragione_sociale);
    var cog = chiaveTestoScheda(dati.cognome);
    var nom = chiaveTestoScheda(dati.nome);
    if (!cf && !rag && !(cog && nom)) return null;
    return (lista || []).find(function(r) {
        if (r.id === idEscluso) return false;
        if (cf && chiaveCodiceFiscale(r.codice_fiscale) === cf) return true;
        if (rag && chiaveTestoScheda(r.ragione_sociale) === rag) return true;
        if (cog && nom && chiaveTestoScheda(r.cognome) === cog && chiaveTestoScheda(r.nome) === nom) return true;
        return false;
    }) || null;
}

// Testo semplice da mettere nell'HTML dell'avviso.
function escapeTestoScheda(x) {
    return String(x == null ? '' : x)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Nome della scheda per i messaggi.
function nomeSchedaSezione(sezione) {
    return sezione === 'deleghe' ? 'Delega' : sezione === 'verifiche' ? 'Verifica' : 'Inserimento';
}

// Controlla i dati del form e aggiorna l'avviso "già esistente": se c'è un
// doppione mostra il messaggio di pericolo e disabilita Salva, altrimenti
// toglie l'avviso. Restituisce la scheda trovata (o null).
function aggiornaAvvisoDuplicato(form, sezione, avvisoId, getDati, getId) {
    var box = document.getElementById(avvisoId);
    if (!form || !box) return null;
    var id = parseInt(getId ? getId() : 0, 10) || 0;
    var esistente = trovaSchedaDuplicata(sezione, getDati(), id);
    var salvaBtn = form.querySelector('button[type="submit"]');
    if (esistente) {
        var cfTrovato = esistente.codice_fiscale ? ' (CF ' + escapeTestoScheda(esistente.codice_fiscale) + ')' : '';
        // Pulsante per visualizzare la scheda già esistente che ha bloccato il
        // salvataggio.
        var azioneApri = sezione === 'deleghe' ? 'view-delega'
            : sezione === 'verifiche' ? 'view-verifica'
            : 'view-servizio-firma';
        box.innerHTML = '<i class="fas fa-exclamation-triangle"></i>' +
            '<span class="scheda-duplicata-testo"><strong>' + nomeSchedaSezione(sezione) + ' già esistente' + cfTrovato + '.</strong> ' +
            'Esiste già una scheda con questi dati: il salvataggio è bloccato. Modifica quella esistente oppure cambia i dati.</span>' +
            '<button type="button" class="btn btn-outline btn-sm scheda-duplicata-apri" data-action="' + azioneApri + '" data-id="' + esistente.id + '" title="Visualizza la scheda esistente"><i class="fas fa-eye"></i> Visualizza scheda</button>';
        box.hidden = false;
        if (salvaBtn) salvaBtn.disabled = true;
    } else {
        box.innerHTML = '';
        box.hidden = true;
        if (salvaBtn) salvaBtn.disabled = false;
    }
    return esistente;
}

// Collega i controlli al form: l'avviso si aggiorna mentre si scrive, quando
// si sceglie un suggerimento e quando si cambia il tipo.
function collegaAvvisoDuplicato(form, sezione, avvisoId, getDati, getId) {
    if (!form) return null;
    var aggiorna = function() { return aggiornaAvvisoDuplicato(form, sezione, avvisoId, getDati, getId); };
    form.addEventListener('input', aggiorna);
    form.addEventListener('change', aggiorna);
    form.addEventListener('focusout', aggiorna);
    form.addEventListener('click', function() { setTimeout(aggiorna, 0); });
    aggiorna();
    return aggiorna;
}

// Salva una nuova delega: stessa logica della creazione di un contratto
// (validazione, inserimento nel database, aggiornamento della lista, toast)
async function saveDelega() {
    var cognome = document.getElementById('dl_cognome').value.trim();
    var nome = document.getElementById('dl_nome').value.trim();
    var ragione = document.getElementById('dl_rs').value.trim();
    var cf = document.getElementById('dl_cf').value.trim();
    var decUnica = document.getElementById('dl_dec_unica').value.trim();
    var decFatture = document.getElementById('dl_dec_fatture').value.trim();
    var decCassetto = document.getElementById('dl_dec_cassetto').value.trim();
    // Il tipo scelto determina quali campi valgono (come nel contratto:
    // una persona fisica non ha ragione sociale, un'azienda non ha nome/cognome)
    if (getDelegaType() === 'azienda') {
        cognome = '';
        nome = '';
        if (!ragione) {
            showToast('Inserisci la ragione sociale.', 'error');
            return;
        }
    } else {
        ragione = '';
        if (!cognome && !nome) {
            showToast('Inserisci cognome e nome.', 'error');
            return;
        }
    }
    var dati = {
        cognome: cognome || null,
        nome: nome || null,
        ragione_sociale: ragione || null,
        codice_fiscale: cf || null,
        data_scadenza_delega_unica: decUnica || null,
        data_scadenza_fatture_corrispettivi: decFatture || null,
        data_scadenza_cassetto_fiscale: decCassetto || null
    };
    var id = parseInt((document.getElementById('dl_id') || {}).value) || 0;

    // Nella Nuova Delega il Codice Fiscale è obbligatorio
    if (!id && !cf) {
        showToast('Inserisci il codice fiscale.', 'error');
        return;
    }

    // Scheda con gli stessi dati già presente in un'altra scheda: salvataggio
    // bloccato.
    if (trovaSchedaDuplicata('deleghe', dati, id)) {
        showToast('Esiste già una delega con questi dati: salvataggio bloccato.', 'error');
        return;
    }

    if (id) {
        // Modifica di una delega esistente
        var upd = await db.from('deleghe').update(dati).eq('id', id);
        if (upd.error) {
            console.error('Errore update delega:', upd.error);
            showToast('Errore salvataggio delega', 'error');
            return;
        }
        var idx = appData.deleghe.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.deleghe[idx], dati);
        closeModal();
        renderDeleghe();
        renderNotifications();
        showToast('Delega aggiornata!', 'success');
        return;
    }

    await inserisciDelega(dati);
}

// Inserimento della nuova delega.
async function inserisciDelega(dati) {
    var ins = await db.from('deleghe').insert(dati).select('id').single();
    if (ins.error) {
        console.error('Errore insert delega:', ins.error);
        showToast('Errore salvataggio delega', 'error');
        return;
    }
    appData.deleghe.push({ id: ins.data.id, ...dati });
    closeModal();
    renderDeleghe();
    // Aggiorna subito la campanella: una nuova scadenza entro i 20 giorni
    // compare senza aspettare la navigazione.
    renderNotifications();
    showToast('Delega salvata!', 'success');
}

// Scadenze delle deleghe: una riga per ogni data impostata (Delega Unica,
// Cassetto Fiscale, Fatture e Corrispettivi), con la stessa impostazione
// della pagina Scadenze dei contratti.
var TIPI_SCADENZA_DELEGA = [
    { chiave: 'delega_unica', campo: 'data_scadenza_delega_unica', label: 'Delega Unica' },
    { chiave: 'cassetto', campo: 'data_scadenza_cassetto_fiscale', label: 'Cassetto Fiscale' },
    { chiave: 'fatture', campo: 'data_scadenza_fatture_corrispettivi', label: 'Fatture e Corrispettivi' }
];

// Tutte le scadenze delle deleghe, senza filtri: una voce per ogni delega e
// tipo di data. È la base di statistiche, tabella ed esportazione Excel.
function getScadenzeDelegheTutte() {
    var items = [];
    (appData.deleghe || []).forEach(function(d) {
        TIPI_SCADENZA_DELEGA.forEach(function(t) {
            var data = d[t.campo];
            if (!data) return;
            items.push({
                id: d.id,
                delegato: getDelegaLabel(d),
                tipo: t.chiave,
                tipoLabel: t.label,
                data: String(data).slice(0, 10),
                giorni: daysUntil(data)
            });
        });
    });
    return items;
}

// Scadenze filtrate per tipo e per stato, ordinate come in tabella. La usano
// sia la pagina sia l'esportazione Excel, così il file contiene esattamente
// ciò che l'utente sta guardando.
function getScadenzeDelegheFiltrate() {
    var items = getScadenzeDelegheTutte();

    var tipoSel = document.getElementById('filterDelegaScadenzaTipo');
    var statoSel = document.getElementById('filterDelegaScadenzaStato');
    var tipoFiltro = tipoSel ? tipoSel.value : 'tutte';
    var statoFiltro = statoSel ? statoSel.value : 'future';
    if (tipoFiltro !== 'tutte') {
        items = items.filter(function(it) { return it.tipo === tipoFiltro; });
    }
    if (statoFiltro === 'future') {
        items = items.filter(function(it) { return it.giorni >= 0; });
    } else if (statoFiltro === 'scadute') {
        items = items.filter(function(it) { return it.giorni < 0; });
    }

    // Ordine: dalla scadenza più prossima a quella più vecchia. Prima le
    // scadenze non ancora passate dalla più vicina in avanti, poi quelle
    // passate dalla più recente alla più vecchia.
    items.sort(function(a, b) {
        // Oggi (0 giorni) non è ancora scaduta: è la scadenza più prossima
        var aPassata = a.giorni < 0;
        var bPassata = b.giorni < 0;
        if (aPassata !== bPassata) return aPassata ? 1 : -1;
        var cmp = aPassata
            ? b.data.localeCompare(a.data)
            : a.data.localeCompare(b.data);
        if (cmp !== 0) return cmp;
        cmp = a.delegato.localeCompare(b.delegato, 'it');
        if (cmp !== 0) return cmp;
        return a.tipoLabel.localeCompare(b.tipoLabel, 'it');
    });
    return items;
}

function renderScadenzeDeleghe() {
    var tbody = document.getElementById('scadenzeDelegheTableBody');
    if (!tbody) return;

    var deleghe = appData.deleghe || [];
    var items = getScadenzeDelegheTutte();

    // Statistiche: non scadute (tutte le date future, anche oltre i 30
    // giorni), scadute e quante rientrano nei prossimi 20 giorni (la fascia
    // dei promemoria); totale deleghe
    var entro20 = items.filter(function(it) { return it.giorni >= 0 && it.giorni <= 20; });
    var scadute = items.filter(function(it) { return it.giorni < 0; });
    var nonScadute = items.filter(function(it) { return it.giorni >= 0; });
    var setTxt = function(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('statDelegheNonScadute', nonScadute.length);
    setTxt('statDelegheScadute', scadute.length);
    setTxt('statDelegheEntro20', entro20.length);
    setTxt('statDelegheTotale', deleghe.length);

    // Lista filtrata per tipo e stato, ordinata come in tabella
    items = getScadenzeDelegheFiltrate();

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4"><div class="empty-state"><i class="fas fa-calendar"></i><p>Nessuna scadenza trovata</p></div></td></tr>';
        return;
    }

    tbody.innerHTML = items.map(function(it) {
        var rowCls = it.giorni < 0 ? ' class="alert-scaduta"' : (it.giorni <= 30 ? ' class="alert-in-scadenza"' : '');
        return '<tr' + rowCls + '>' +
            '<td><strong>' + it.delegato + '</strong></td>' +
            '<td>' + it.tipoLabel + '</td>' +
            '<td>' + formatDate(it.data) + '</td>' +
            '<td><div class="td-actions"><button type="button" data-action="view-delega" data-id="' + it.id + '" title="Dettagli"><i class="fas fa-eye"></i></button></div></td>' +
            '</tr>';
    }).join('');
}

// Scheda della delega condivisa da creazione e modifica: i campi sono
// precompilati quando si modifica una delega esistente.
function delegaFormHtml(d) {
    var isAz = !!(d && d.ragione_sociale && !d.nome);
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') : '';
    };
    var dataVal = function(x) { return x ? String(x).slice(0, 10) : ''; };
    var     html = '<form id="delegaForm" class="form-grid">';
    html += '<input type="hidden" id="dl_id" value="' + (d && d.id ? d.id : '') + '">';
    html += '<div class="scheda-duplicata-avviso full" id="dlAvvisoDuplicato" hidden></div>';
    html += '<div class="form-group full"><label>Tipo</label>';
    html += '<div class="radio-group" style="display:flex;gap:16px;margin-top:6px">';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="dl_tipo" value="pf"' + (!isAz ? ' checked' : '') + ' onchange="toggleDelegaType(this.value)"> Persona Fisica</label>';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="dl_tipo" value="azienda"' + (isAz ? ' checked' : '') + ' onchange="toggleDelegaType(this.value)"> Azienda</label>';
    html += '</div></div>';
    // Nella Nuova Delega (nessuna delega da modificare) il Codice Fiscale è obbligatorio
    var cfObbligatorio = !d;
    html += '<div class="form-group"><label>Codice Fiscale' + (cfObbligatorio ? ' <span class="req">*</span>' : '') + '</label><input type="text" id="dl_cf" autocomplete="off" value="' + esc(d && d.codice_fiscale) + '"' + (cfObbligatorio ? ' required' : '') + '></div>';
    html += '<div class="form-group" id="dlGrpCognome"><label>Cognome</label><input type="text" id="dl_cognome" autocomplete="off" value="' + esc(d && d.cognome) + '"></div>';
    html += '<div class="form-group" id="dlGrpNome"><label>Nome</label><input type="text" id="dl_nome" autocomplete="off" value="' + esc(d && d.nome) + '"></div>';
    html += '<div class="form-group" id="dlGrpRs"><label>Ragione Sociale</label><input type="text" id="dl_rs" autocomplete="off" value="' + esc(d && d.ragione_sociale) + '"></div>';
    html += '<div class="form-group"><label>Data Scadenza Delega Unica</label><input type="date" id="dl_dec_unica" autocomplete="off" value="' + dataVal(d && d.data_scadenza_delega_unica) + '"></div>';
    html += '<div class="form-group"><label>Data Scadenza Cassetto Fiscale</label><input type="date" id="dl_dec_cassetto" autocomplete="off" value="' + dataVal(d && d.data_scadenza_cassetto_fiscale) + '"></div>';
    html += '<div class="form-group"><label>Data Scadenza Fatture e Corrispettivi</label><input type="date" id="dl_dec_fatture" autocomplete="off" value="' + dataVal(d && d.data_scadenza_fatture_corrispettivi) + '"></div>';
    html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
    html += '</form>';
    return html;
}

function getDelegaLabel(d) {
    if (!d) return '';
    var nome = [d.cognome, d.nome].filter(Boolean).join(' ');
    return d.ragione_sociale || nome || d.codice_fiscale || ('Delega #' + d.id);
}

async function deleteDelega(id) {
    var { error } = await db.from('deleghe').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.deleghe = appData.deleghe.filter(function(d) { return d.id !== id; });
    closeModal();
    renderDeleghe();
    renderNotifications();
    showToast('Delega eliminata', 'info');
}

// --- Marchi ---
// Elenco ordinato per Cognome (ragione sociale per le aziende), poi
// Ragione Sociale e Nome, con persone fisiche e aziende mescolate; a
// parità di soggetto si usa il numero del marchio.
function ordinaMarchiPerLista(list) {
    return (list || []).slice().sort(function(a, b) {
        var cmp = confrontaChiaviSoggetto(chiaveOrdinamentoSoggetto(a), chiaveOrdinamentoSoggetto(b));
        if (cmp !== 0) return cmp;
        return String(a.numero_identificativo || '').localeCompare(String(b.numero_identificativo || ''), 'it', { numeric: true });
    });
}

function getMarchioLabel(m) {
    if (!m) return '';
    var nome = [m.cognome, m.nome].filter(Boolean).join(' ');
    // I dati piu' vecchi avevano solo la denominazione: resta come fallback
    return m.ragione_sociale || nome || m.numero_identificativo || m.denominazione || ('Marchio #' + m.id);
}

// Tipo del marchio in creazione/modifica: stessa logica di contratti e deleghe
function getMarchioTipo() {
    var radio = document.querySelector('input[name="mk_tipo"]:checked');
    return radio ? radio.value : 'pf';
}

function toggleMarchioType(tipo) {
    var isAzienda = tipo === 'azienda';
    // Cambiando tipo i suggerimenti sul codice fiscale già aperti non valgono più
    document.querySelectorAll('.cf-suggestions.show').forEach(function(el) { el.classList.remove('show'); });
    var cogEl = document.getElementById('mk_cognome');
    var nomEl = document.getElementById('mk_nome');
    var rsEl = document.getElementById('mk_rs');
    var grpCog = document.getElementById('mkGrpCognome');
    var grpNom = document.getElementById('mkGrpNome');
    var grpRs = document.getElementById('mkGrpRs');
    if (cogEl) cogEl.disabled = isAzienda;
    if (nomEl) nomEl.disabled = isAzienda;
    if (rsEl) rsEl.disabled = !isAzienda;
    if (grpCog) grpCog.style.opacity = isAzienda ? '0.4' : '1';
    if (grpNom) grpNom.style.opacity = isAzienda ? '0.4' : '1';
    if (grpRs) grpRs.style.opacity = isAzienda ? '1' : '0.4';
}

function renderMarchi() {
    var tbody = document.getElementById('marchiTableBody');
    if (!tbody) return;
    var list = ordinaMarchiPerLista(appData.marchi);
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="table-empty-cell">Nessun marchio presente</td></tr>';
        return;
    }
    tbody.innerHTML = list.map(function(m) {
        // Colonne: Soggetto, Codice Fiscale, N. Identificativo, Azioni
        return '<tr><td>' + getMarchioLabel(m) + '</td>' +
            '<td>' + (m.codice_fiscale || '-') + '</td>' +
            '<td><strong>' + (m.numero_identificativo || '-') + '</strong></td>' +
            '<td><div class="td-actions">' +
            '<button type="button" data-action="view-marchio" data-id="' + m.id + '" title="Visualizza"><i class="fas fa-eye"></i></button>' +
            '<button type="button" data-action="edit-marchio" data-id="' + m.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
            '<button type="button" class="danger" data-action="delete-marchio" data-id="' + m.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
            '</div></td></tr>';
    }).join('');
}

// Scheda del marchio condivisa da creazione e modifica: i campi sono
// precompilati quando si modifica un marchio esistente.
function marchioFormHtml(m) {
    var isAz = !!(m && m.ragione_sociale && !m.nome && !m.cognome);
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') : '';
    };
    var dataVal = function(x) { return x ? String(x).slice(0, 10) : ''; };
    var html = '<form id="marchioForm" class="form-grid">';
    html += '<input type="hidden" id="mk_id" value="' + (m && m.id ? m.id : '') + '">';
    html += '<div class="form-group"><label>Numero Identificativo <span class="req">*</span></label><input type="text" id="mk_numero_id" autocomplete="off" value="' + esc(m && m.numero_identificativo) + '" required></div>';
    html += '<div class="form-group full"><label>Tipo</label>';
    html += '<div class="radio-group" style="display:flex;gap:16px;margin-top:6px">';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="mk_tipo" value="pf"' + (!isAz ? ' checked' : '') + ' onchange="toggleMarchioType(this.value)"> Persona Fisica</label>';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="mk_tipo" value="azienda"' + (isAz ? ' checked' : '') + ' onchange="toggleMarchioType(this.value)"> Azienda</label>';
    html += '</div></div>';
    // Nel Nuovo Marchio (nessun marchio da modificare) il Codice Fiscale è obbligatorio
    var cfObbligatorio = !m;
    html += '<div class="form-group"><label>Codice Fiscale' + (cfObbligatorio ? ' <span class="req">*</span>' : '') + '</label><input type="text" id="mk_cf" autocomplete="off" value="' + esc(m && m.codice_fiscale) + '"' + (cfObbligatorio ? ' required' : '') + '></div>';
    html += '<div class="form-group" id="mkGrpCognome"><label>Cognome</label><input type="text" id="mk_cognome" autocomplete="off" value="' + esc(m && m.cognome) + '"></div>';
    html += '<div class="form-group" id="mkGrpNome"><label>Nome</label><input type="text" id="mk_nome" autocomplete="off" value="' + esc(m && m.nome) + '"></div>';
    html += '<div class="form-group" id="mkGrpRs"><label>Ragione Sociale</label><input type="text" id="mk_rs" autocomplete="off" value="' + esc(m && m.ragione_sociale) + '"></div>';
    html += '<div class="form-group"><label>Data Scadenza</label><input type="date" id="mk_scadenza" autocomplete="off" value="' + dataVal(m && m.data_scadenza) + '"></div>';
    html += '<div class="form-group full"><label>Note</label><textarea id="mk_note">' + esc(m && m.note) + '</textarea></div>';
    html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
    html += '</form>';
    return html;
}

async function saveMarchio() {
    var id = parseInt((document.getElementById('mk_id') || {}).value) || 0;
    var numero = document.getElementById('mk_numero_id').value.trim();
    var cognome = document.getElementById('mk_cognome').value.trim();
    var nome = document.getElementById('mk_nome').value.trim();
    var ragione = document.getElementById('mk_rs').value.trim();
    var cf = document.getElementById('mk_cf').value.trim();
    var dataScadenza = document.getElementById('mk_scadenza').value || null;
    var note = document.getElementById('mk_note').value.trim() || null;
    if (!numero) {
        showToast('Inserisci il numero identificativo del marchio.', 'error');
        return;
    }
    // Nel Nuovo Marchio il Codice Fiscale è obbligatorio
    if (!id && !cf) {
        showToast('Inserisci il codice fiscale.', 'error');
        return;
    }
    // Il tipo scelto determina quali campi valgono (come nel contratto:
    // una persona fisica non ha ragione sociale, un'azienda non ha nome/cognome)
    if (getMarchioTipo() === 'azienda') {
        cognome = '';
        nome = '';
        if (!ragione) {
            showToast('Inserisci la ragione sociale.', 'error');
            return;
        }
    } else {
        ragione = '';
        if (!cognome && !nome) {
            showToast('Inserisci cognome e nome.', 'error');
            return;
        }
    }
    var dati = {
        numero_identificativo: numero,
        cognome: cognome || null,
        nome: nome || null,
        ragione_sociale: ragione || null,
        codice_fiscale: cf || null,
        data_scadenza: dataScadenza,
        note: note
    };
    if (id) {
        var upd = await db.from('marchi').update(dati).eq('id', id);
        if (upd.error) {
            console.error('Errore update marchio:', upd.error);
            showToast('Errore salvataggio marchio', 'error');
            return;
        }
        var idx = appData.marchi.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.marchi[idx], dati);
    } else {
        var ins = await db.from('marchi').insert(dati).select('id').single();
        if (ins.error) {
            console.error('Errore insert marchio:', ins.error);
            showToast('Errore salvataggio marchio', 'error');
            return;
        }
        appData.marchi.push({ id: ins.data.id, ...dati });
    }
    closeModal();
    renderMarchi();
    renderNotifications();
    showToast(id ? 'Marchio aggiornato!' : 'Marchio salvato!', 'success');
}

async function deleteMarchio(id) {
    var { error } = await db.from('marchi').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.marchi = appData.marchi.filter(function(m) { return m.id !== id; });
    closeModal();
    renderMarchi();
    renderNotifications();
    showToast('Marchio eliminato', 'info');
}

// --- Firma digitale - ADE - SPID - CIE - Tessera Sanitaria ---
// Ogni riga di servizi_firma raccoglie i dati del soggetto (Inserimento) e
// quelli dei cinque servizi. Password e PIN si salvano e si mostrano in
// chiaro, come richiesto.
function getServizioFirmaLabel(s) {
    if (!s) return '';
    var nome = [s.cognome, s.nome].filter(Boolean).join(' ').trim();
    return (nome || String(s.codice_fiscale || '')).trim();
}

// Sezioni dei servizi e campi che le compongono. L'Inserimento (codice
// fiscale, cognome, nome) non è qui: è obbligatorio per ogni record e non va
// considerato nel calcolo delle parti compilate. Le caselle di spunta (Remota,
// Dismesso) contano come compilate solo se spuntate: una sezione è completa
// quando tutti i suoi campi sono compilati, parziale quando ne è compilato
// almeno uno.
var SEZIONI_SERVIZIO_FIRMA = [
    { nome: 'Firma digitale', campi: ['firma_data_scadenza', 'firma_data_restituzione', 'firma_note', 'firma_remota'] },
    { nome: 'ADE', campi: ['ade_password_iniziale', 'ade_codice_fiscale', 'ade_password', 'ade_pin', 'ade_ragione_sociale', 'ade_pin_ragione_sociale', 'ade_note', 'ade_dismesso'] },
    { nome: 'SPID', campi: ['spid_gestore', 'spid_nome_utente', 'spid_password', 'spid_pin_applicazione'] },
    { nome: 'CIE', campi: ['cie_password', 'cie_pin'] },
    { nome: 'Tessera sanitaria', campi: ['ts_pin'] }
];

// Colonne mostrate nell'elenco quando si sceglie una singola parte dal menù
// a tendina della pagina. L'Inserimento non ha una voce propria (Cognome e
// Nome sono già le prime due colonne dell'elenco completo). In coda ci sono
// sempre le Azioni.
var COLONNE_ELENCO_FIRMA = [
    { nome: 'Firma digitale', titolo: 'Firma Digitale', colonne: [
        { label: 'Data Scadenza', campo: 'firma_data_scadenza', tipo: 'data' },
        { label: 'Data Restituzione', campo: 'firma_data_restituzione', tipo: 'data' },
        { label: 'Remota', campo: 'firma_remota', tipo: 'bool' },
        { label: 'Note', campo: 'firma_note', tipo: 'compilato' }
    ] },
    { nome: 'ADE', titolo: 'ADE', colonne: [
        { label: 'Password Iniziale', campo: 'ade_password_iniziale' },
        { label: 'Codice Fiscale', campo: 'ade_codice_fiscale' },
        { label: 'Password', campo: 'ade_password' },
        { label: 'PIN', campo: 'ade_pin' },
        { label: 'Dismesso', campo: 'ade_dismesso', tipo: 'bool' },
        { label: 'Ragione Sociale', campo: 'ade_ragione_sociale', tipo: 'righe' },
        { label: 'PIN', campo: 'ade_pin_ragione_sociale', tipo: 'righe' },
        { label: 'Note', campo: 'ade_note', tipo: 'compilato' }
    ] },
    { nome: 'SPID', titolo: 'SPID', colonne: [
        { label: 'Gestore', campo: 'spid_gestore' },
        { label: 'Nome Utente', campo: 'spid_nome_utente' },
        { label: 'Password', campo: 'spid_password' },
        { label: 'PIN Applicazione', campo: 'spid_pin_applicazione' }
    ] },
    { nome: 'CIE', titolo: 'CIE', colonne: [
        { label: 'Password', campo: 'cie_password' },
        { label: 'PIN', campo: 'cie_pin' }
    ] },
    { nome: 'Tessera sanitaria', titolo: 'Tessera Sanitaria', colonne: [
        { label: 'PIN', campo: 'ts_pin' }
    ] }
];

// Caselle di spunta: contano come compilate solo se spuntate.
var CASCELLE_SERVIZIO_FIRMA = ['firma_remota', 'ade_dismesso'];

function campoCompilatoServizioFirma(s, campo) {
    if (!s) return false;
    if (CASCELLE_SERVIZIO_FIRMA.indexOf(campo) >= 0) return !!s[campo];
    return s[campo] != null && String(s[campo]).trim() !== '';
}

// Ragioni sociali dell'ADE: possono essere più d'una. Nella colonna sono
// salvate una per riga, con i PIN nello stesso ordine (riga vuota se il PIN
// di una ragione sociale non c'è).
function adeRigheRagioneSociale(s) {
    var rs = String((s && s.ade_ragione_sociale) || '');
    var pin = String((s && s.ade_pin_ragione_sociale) || '');
    var righePin = pin.split('\n');
    return rs.split('\n').map(function(riga, i) {
        return { rs: riga.trim(), pin: String(righePin[i] || '').trim() };
    }).filter(function(riga) {
        return riga.rs !== '' || riga.pin !== '';
    });
}

// Valore su più righe (ragioni sociali e PIN): una sola riga con il separatore
// scelto, '-' quando non c'è nulla.
function adeTestoRighe(valore, separatore) {
    var righe = String(valore == null ? '' : valore).split('\n').map(function(riga) {
        return riga.trim();
    }).filter(Boolean);
    return righe.length ? righe.join(separatore) : '-';
}

// Una riga della finestra Inserimento: Ragione Sociale e PIN affiancati.
function adeRigaRagioneSocialeHtml(rs, pin) {
    var esc = function(x) {
        return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    return '<div class="ade-rs-row">' +
        '<input type="text" class="sf-ade-rs" autocomplete="off" placeholder="Ragione Sociale" value="' + esc(rs) + '">' +
        '<input type="text" class="sf-ade-pin-rs" autocomplete="off" placeholder="PIN" value="' + esc(pin) + '">' +
        '<button type="button" class="btn-rimuovi-rs" data-action="remove-ade-rs" title="Rimuovi ragione sociale"><i class="fas fa-trash"></i></button>' +
        '</div>';
}

function aggiungiRigaRagioneSociale() {
    var list = document.getElementById('sf_ade_rs_list');
    if (!list) return;
    list.insertAdjacentHTML('beforeend', adeRigaRagioneSocialeHtml('', ''));
    var input = list.lastElementChild ? list.lastElementChild.querySelector('.sf-ade-rs') : null;
    if (input) input.focus();
}

function rimuoviRigaRagioneSociale(btn) {
    var list = document.getElementById('sf_ade_rs_list');
    var riga = btn ? btn.closest('.ade-rs-row') : null;
    if (!list || !riga) return;
    riga.remove();
    // Resta sempre una riga vuota, così si può scrivere subito.
    if (!list.querySelector('.ade-rs-row')) {
        list.insertAdjacentHTML('beforeend', adeRigaRagioneSocialeHtml('', ''));
    }
}

// Stato di compilazione delle sezioni: solo quelle con almeno un campo
// compilato, con il numero di campi pieni e il totale.
function getStatoSezioniServizioFirma(s) {
    return SEZIONI_SERVIZIO_FIRMA.map(function(sez) {
        var compilati = sez.campi.filter(function(c) {
            return campoCompilatoServizioFirma(s, c);
        }).length;
        return { nome: sez.nome, compilati: compilati, totale: sez.campi.length };
    }).filter(function(st) { return st.compilati > 0; });
}

// Cella "Compilati": i nomi delle sezioni con almeno un campo compilato,
// senza colori né distinzione tra completa e parziale.
function servizioFirmaCellaCompilati(s) {
    var stati = getStatoSezioniServizioFirma(s);
    if (stati.length === 0) return '-';
    return stati.map(function(st) { return st.nome; }).join(', ');
}

// Cognome e Nome del soggetto (fallback sul codice fiscale per i dati vecchi).
function getServizioFirmaNomeCognome(s) {
    if (!s) return '';
    return [s.cognome, s.nome].filter(Boolean).join(' ').trim() || String(s.codice_fiscale || '').trim();
}

// Riempie (una volta sola) il menù a tendina che sceglie la parte da vedere
// nell'elenco: la voce vuota è l'elenco completo.
function popolaFiltroSezioneFirma() {
    var sel = document.getElementById('filterFirmaSezione');
    if (!sel) return;
    var corrente = sel.value;
    var html = '<option value="">Elenco completo</option>';
    COLONNE_ELENCO_FIRMA.forEach(function(sez) {
        html += '<option value="' + sez.nome + '">' + sez.titolo + '</option>';
    });
    sel.innerHTML = html;
    sel.value = corrente;
}

// Ordine dell'elenco: prima il cognome, poi il nome. Le voci senza
// cognome/nome finiscono in fondo invece che in cima.
function confrontaServiziFirma(a, b) {
    var cmp = function(x, y) {
        x = String(x == null ? '' : x).trim();
        y = String(y == null ? '' : y).trim();
        if (!x && y) return 1;
        if (x && !y) return -1;
        return x.localeCompare(y, 'it', { sensitivity: 'base' });
    };
    return cmp(a.cognome, b.cognome) || cmp(a.nome, b.nome);
}

// Valore di un campo nella tabella della singola parte.
function servizioFirmaValoreCella(col, s) {
    var val = s ? s[col.campo] : null;
    var compilato = val != null && String(val).trim() !== '';
    if (col.tipo === 'bool') return val ? 'Sì' : 'No';
    // 'righe' (più ragioni sociali): una riga sola, separate dalla virgola
    if (col.tipo === 'righe') return adeTestoRighe(val, ', ');
    // 'compilato' (es. le Note): non mostra il testo, dice solo se c'è o no
    if (col.tipo === 'compilato') return compilato ? 'Sì' : 'No';
    if (col.tipo === 'data') return val ? formatDate(val) : '-';
    return compilato ? String(val) : '-';
}

function renderServiziFirma() {
    var tbody = document.getElementById('serviziFirmaTableBody');
    if (!tbody) return;
    popolaFiltroSezioneFirma();
    var table = document.getElementById('serviziFirmaTable');
    var sel = document.getElementById('filterFirmaSezione');
    var sezione = sel ? sel.value : '';
    var sez = COLONNE_ELENCO_FIRMA.filter(function(x) { return x.nome === sezione; })[0] || null;

    // Il pulsante Elimina compare solo nell'elenco completo: nelle singole
    // parti (Firma digitale, ADE, SPID, CIE, Tessera sanitaria) restano solo
    // Visualizza e Modifica.
    var azioni = function(s) {
        var html = '<td><div class="td-actions">' +
            '<button type="button" data-action="view-servizio-firma" data-id="' + s.id + '" title="Visualizza"><i class="fas fa-eye"></i></button>' +
            '<button type="button" data-action="edit-servizio-firma" data-id="' + s.id + '" title="Modifica"><i class="fas fa-pen"></i></button>';
        if (!sez) {
            html += '<button type="button" class="danger" data-action="delete-servizio-firma" data-id="' + s.id + '" title="Elimina"><i class="fas fa-trash"></i></button>';
        }
        return html + '</div></td>';
    };

    var list = (appData.servizi_firma || []).slice().sort(confrontaServiziFirma);

    // Intestazioni: nel completo Cognome, Nome, Compilati, Azioni; per una
    // singola parte Cognome, Nome, i campi della parte, Azioni.
    var intestazioni = '<tr><th>Cognome</th><th>Nome</th>';
    if (sez) {
        sez.colonne.forEach(function(col) { intestazioni += '<th>' + col.label + '</th>'; });
    } else {
        intestazioni += '<th>Compilati</th>';
    }
    intestazioni += '<th>Azioni</th></tr>';
    if (table) {
        var trHead = table.querySelector('thead tr');
        if (trHead) trHead.innerHTML = intestazioni.replace(/^<tr>|<\/tr>$/g, '');
    }

    // Con una parte scelta restano solo i servizi che hanno quella parte
    // compilata del tutto o in parte.
    if (sez) {
        list = list.filter(function(s) {
            return getStatoSezioniServizioFirma(s).some(function(st) { return st.nome === sez.nome; });
        });
    }

    var colonneCount = 3 + (sez ? sez.colonne.length : 0);
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="' + colonneCount + '" class="table-empty-cell">' +
            (sez ? 'Nessun servizio con ' + sez.titolo + ' compilata' : 'Nessun servizio registrato') + '</td></tr>';
        return;
    }
    tbody.innerHTML = list.map(function(s) {
        var righe = '<td>' + (s.cognome || '-') + '</td><td>' + (s.nome || '-') + '</td>';
        if (sez) {
            sez.colonne.forEach(function(col) { righe += '<td>' + servizioFirmaValoreCella(col, s) + '</td>'; });
        } else {
            righe += '<td>' + servizioFirmaCellaCompilati(s) + '</td>';
        }
        return '<tr>' + righe + azioni(s) + '</tr>';
    }).join('');
}

// Finestra di inserimento: sei riquadri come in "Nuovo Contratto" (barra del
// titolo e campi sulla griglia), ognuno con i propri campi.
function servizioFirmaFormHtml(s) {
    s = s || {};
    // Valori già presenti quando si modifica un inserimento esistente
    var escVal = function(x) {
        return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var v = function(k) { return escVal(s[k]); };
    var d = function(k) { return s[k] ? String(s[k]).slice(0, 10) : ''; };
    var chk = function(k) { return s[k] ? ' checked' : ''; };
    var html = '<form id="servizioFirmaForm" class="form-grid">';
    html += '<input type="hidden" id="sf_id" value="' + (s.id || '') + '">';
    html += '<div class="scheda-duplicata-avviso full" id="sfAvvisoDuplicato" hidden></div>';

    html += '<div class="form-section-title full"><i class="fas fa-circle-plus"></i> Inserimento</div>';
    html += '<div class="form-group"><label>Codice Fiscale <span class="req">*</span></label><input type="text" id="sf_cf" autocomplete="off" value="' + v('codice_fiscale') + '" required></div>';
    html += '<div class="form-group"><label>Cognome <span class="req">*</span></label><input type="text" id="sf_cognome" autocomplete="off" value="' + v('cognome') + '" required></div>';
    html += '<div class="form-group"><label>Nome <span class="req">*</span></label><input type="text" id="sf_nome" autocomplete="off" value="' + v('nome') + '" required></div>';

    html += '<div class="form-section-title full"><i class="fas fa-signature"></i> Firma Digitale</div>';
    html += '<div class="form-group"><label>Data Scadenza</label><input type="date" id="sf_firma_scadenza" value="' + d('firma_data_scadenza') + '"></div>';
    html += '<div class="form-group"><label>Data Restituzione</label><input type="date" id="sf_firma_restituzione" value="' + d('firma_data_restituzione') + '"></div>';
    html += '<div class="form-group"><label class="form-check"><input type="checkbox" id="sf_firma_remota"' + chk('firma_remota') + '> Remota</label></div>';
    html += '<div class="form-group full"><label>Note</label><textarea id="sf_firma_note">' + v('firma_note') + '</textarea></div>';

    html += '<div class="form-section-title full"><i class="fas fa-landmark"></i> ADE</div>';
    html += '<div class="form-group"><label>Password Iniziale</label><input type="text" id="sf_ade_password_iniziale" autocomplete="off" data-case-skip="1" value="' + v('ade_password_iniziale') + '"></div>';
    html += '<div class="form-group"><label>Codice Fiscale</label><input type="text" id="sf_ade_cf" autocomplete="off" value="' + v('ade_codice_fiscale') + '"></div>';
    html += '<div class="form-group"><label>Password</label><input type="text" id="sf_ade_password" autocomplete="off" data-case-skip="1" value="' + v('ade_password') + '"></div>';
    html += '<div class="form-group"><label>PIN</label><input type="text" id="sf_ade_pin" autocomplete="off" value="' + v('ade_pin') + '"></div>';
    html += '<div class="form-group full"><label class="form-check"><input type="checkbox" id="sf_ade_dismesso"' + chk('ade_dismesso') + '> Dismesso</label></div>';
    // Le ragioni sociali possono essere più d'una: una riga (con il suo PIN)
    // per ciascuna, e il pulsante per aggiungerne altre.
    html += '<div class="form-group full"><label>Ragioni Sociali</label><div class="ade-rs-list" id="sf_ade_rs_list">';
    var righeRs = adeRigheRagioneSociale(s);
    if (righeRs.length === 0) righeRs = [{ rs: '', pin: '' }];
    righeRs.forEach(function(riga) {
        html += adeRigaRagioneSocialeHtml(riga.rs, riga.pin);
    });
    html += '</div>';
    html += '<div class="ade-rs-actions"><button type="button" class="btn btn-outline btn-sm" data-action="add-ade-rs"><i class="fas fa-plus"></i> Aggiungi ragione sociale</button></div>';
    html += '</div>';
    html += '<div class="form-group full"><label>Note</label><textarea id="sf_ade_note">' + v('ade_note') + '</textarea></div>';

    html += '<div class="form-section-title full"><i class="fas fa-id-badge"></i> SPID</div>';
    html += '<div class="form-group"><label>Gestore</label><input type="text" id="sf_spid_gestore" autocomplete="off" value="' + v('spid_gestore') + '"></div>';
    html += '<div class="form-group"><label>Nome Utente</label><input type="text" id="sf_spid_nome_utente" autocomplete="off" data-case-skip="1" value="' + v('spid_nome_utente') + '"></div>';
    html += '<div class="form-group"><label>Password</label><input type="text" id="sf_spid_password" autocomplete="off" data-case-skip="1" value="' + v('spid_password') + '"></div>';
    html += '<div class="form-group"><label>PIN Applicazione</label><input type="text" id="sf_spid_pin" autocomplete="off" value="' + v('spid_pin_applicazione') + '"></div>';

    html += '<div class="form-section-title full"><i class="fas fa-id-card"></i> CIE</div>';
    html += '<div class="form-group"><label>Password</label><input type="text" id="sf_cie_password" autocomplete="off" data-case-skip="1" value="' + v('cie_password') + '"></div>';
    html += '<div class="form-group"><label>PIN</label><input type="text" id="sf_cie_pin" autocomplete="off" value="' + v('cie_pin') + '"></div>';

    html += '<div class="form-section-title full"><i class="fas fa-notes-medical"></i> Tessera Sanitaria</div>';
    html += '<div class="form-group"><label>PIN</label><input type="text" id="sf_ts_pin" autocomplete="off" value="' + v('ts_pin') + '"></div>';

    html += '<div class="form-actions full">';
    html += '<button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button>';
    html += '</div>';
    html += '</form>';
    return html;
}

async function saveServizioFirma() {
    var val = function(idCampo) {
        var el = document.getElementById(idCampo);
        return el ? String(el.value).trim() : '';
    };
    var chk = function(idCampo) {
        var el = document.getElementById(idCampo);
        return (el && el.checked) ? 1 : 0;
    };
    var cf = val('sf_cf');
    var cognome = val('sf_cognome');
    var nome = val('sf_nome');
    if (!cf || !cognome || !nome) {
        showToast('Compila codice fiscale, cognome e nome.', 'error');
        return;
    }
    // Ragioni sociali dell'ADE: una riga per ciascuna, con il PIN nello stesso
    // ordine (riga vuota se il PIN manca).
    var righeRs = Array.prototype.slice.call(document.querySelectorAll('#sf_ade_rs_list .ade-rs-row')).map(function(riga) {
        var rsEl = riga.querySelector('.sf-ade-rs');
        var pinEl = riga.querySelector('.sf-ade-pin-rs');
        return {
            rs: rsEl ? String(rsEl.value).trim() : '',
            pin: pinEl ? String(pinEl.value).trim() : ''
        };
    }).filter(function(riga) {
        return riga.rs !== '' || riga.pin !== '';
    });
    var righeRsTesto = righeRs.map(function(riga) { return riga.rs; }).join('\n');
    var righePinRsTesto = righeRs.some(function(riga) { return riga.pin !== ''; })
        ? righeRs.map(function(riga) { return riga.pin; }).join('\n')
        : '';
    var dati = {
        cognome: cognome,
        nome: nome,
        codice_fiscale: cf,
        firma_data_scadenza: val('sf_firma_scadenza') || null,
        firma_data_restituzione: val('sf_firma_restituzione') || null,
        firma_remota: chk('sf_firma_remota'),
        firma_note: val('sf_firma_note') || null,
        ade_password_iniziale: val('sf_ade_password_iniziale') || null,
        ade_codice_fiscale: val('sf_ade_cf') || null,
        ade_password: val('sf_ade_password') || null,
        ade_pin: val('sf_ade_pin') || null,
        ade_dismesso: chk('sf_ade_dismesso'),
        ade_ragione_sociale: righeRsTesto || null,
        ade_pin_ragione_sociale: righePinRsTesto || null,
        ade_note: val('sf_ade_note') || null,
        spid_gestore: val('sf_spid_gestore') || null,
        spid_nome_utente: val('sf_spid_nome_utente') || null,
        spid_password: val('sf_spid_password') || null,
        spid_pin_applicazione: val('sf_spid_pin') || null,
        cie_password: val('sf_cie_password') || null,
        cie_pin: val('sf_cie_pin') || null,
        ts_pin: val('sf_ts_pin') || null
    };
    var id = parseInt(val('sf_id'), 10) || 0;
    // Scheda con gli stessi dati già presente in un'altra scheda: salvataggio
    // bloccato.
    if (trovaSchedaDuplicata('servizi_firma', dati, id)) {
        showToast('Esiste già una scheda con questi dati: salvataggio bloccato.', 'error');
        return;
    }
    if (id) {
        // Modifica di un inserimento esistente
        var upd = await db.from('servizi_firma').update(dati).eq('id', id);
        if (upd.error) {
            console.error('Errore update servizio firma:', upd.error);
            showToast('Errore salvataggio servizio', 'error');
            return;
        }
        var idx = (appData.servizi_firma || []).findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.servizi_firma[idx], dati);
        closeModal();
        renderServiziFirma();
        var pScadenzeUpd = document.getElementById('page-scadenze-firma-digitale');
        if (pScadenzeUpd && pScadenzeUpd.classList.contains('active')) renderScadenzeFirma();
        showToast('Servizio aggiornato!', 'success');
        return;
    }

    await inserisciServizioFirma(dati);
}

// Inserimento della nuova scheda Firma.
async function inserisciServizioFirma(dati) {
    var ins = await db.from('servizi_firma').insert(dati).select('id').single();
    if (ins.error) {
        console.error('Errore insert servizio firma:', ins.error);
        showToast('Errore salvataggio servizio', 'error');
        return;
    }
    appData.servizi_firma.push({ id: ins.data.id, ...dati });
    closeModal();
    renderServiziFirma();
    // Se è aperta la pagina Scadenze della sezione, si aggiorna subito
    var pScadenze = document.getElementById('page-scadenze-firma-digitale');
    if (pScadenze && pScadenze.classList.contains('active')) renderScadenzeFirma();
    showToast('Servizio salvato!', 'success');
}

async function deleteServizioFirma(id) {
    var { error } = await db.from('servizi_firma').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.servizi_firma = (appData.servizi_firma || []).filter(function(s) { return s.id !== id; });
    closeModal();
    renderServiziFirma();
    showToast('Servizio eliminato', 'info');
}

// Scadenze della Firma Digitale: una riga per servizio con la data di scadenza
// e quella di restituzione affiancate. Entrano solo i servizi con almeno una
// delle due date ancora da scadere (oggi compreso), ordinati dalla data più
// imminente alla più lontana e poi per cognome e nome.
function getScadenzeFirmaServizi() {
    var rows = [];
    (appData.servizi_firma || []).forEach(function(s) {
        var dataScadenza = s.firma_data_scadenza ? String(s.firma_data_scadenza).slice(0, 10) : '';
        var dataRestituzione = s.firma_data_restituzione ? String(s.firma_data_restituzione).slice(0, 10) : '';
        var future = [];
        if (dataScadenza && daysUntil(dataScadenza) >= 0) future.push(dataScadenza);
        if (dataRestituzione && daysUntil(dataRestituzione) >= 0) future.push(dataRestituzione);
        if (future.length === 0) return;
        future.sort();
        rows.push({
            id: s.id,
            cognome: s.cognome || '',
            nome: s.nome || '',
            dataScadenza: dataScadenza,
            dataRestituzione: dataRestituzione,
            prossima: future[0]
        });
    });

    rows.sort(function(a, b) {
        var cmp = a.prossima.localeCompare(b.prossima);
        if (cmp !== 0) return cmp;
        return confrontaServiziFirma(a, b);
    });
    return rows;
}

function renderScadenzeFirma() {
    var tbody = document.getElementById('scadenzeFirmaTableBody');
    if (!tbody) return;

    var items = getScadenzeFirmaServizi();

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="fas fa-calendar"></i><p>Nessuna scadenza futura trovata</p></div></td></tr>';
        return;
    }

    tbody.innerHTML = items.map(function(it) {
        return '<tr>' +
            '<td><strong>' + it.cognome + '</strong></td>' +
            '<td>' + it.nome + '</td>' +
            '<td>' + (it.dataScadenza ? formatDate(it.dataScadenza) : '-') + '</td>' +
            '<td>' + (it.dataRestituzione ? formatDate(it.dataRestituzione) : '-') + '</td>' +
            '<td><div class="td-actions"><button type="button" data-action="view-servizio-firma" data-id="' + it.id + '" title="Dettagli"><i class="fas fa-eye"></i></button></div></td>' +
            '</tr>';
    }).join('');
}

// Esporta in Excel l'elenco delle scadenze della Firma Digitale esattamente
// come a video: solo non scadute, dalla più imminente alla più lontana.
function exportScadenzeFirmaExcel() {
    var list = getScadenzeFirmaServizi();
    if (list.length === 0) {
        showToast('Nessuna scadenza da esportare', 'error');
        return;
    }

    var COLONNE = ['Cognome', 'Nome', 'Data Scadenza', 'Data Restituzione'];
    var LARGHEZZE = [28, 28, 18, 18];

    var righeDati = list.map(function(it) {
        return [
            { t: 's', s: S_TESTO, v: it.cognome },
            { t: 's', s: S_TESTO, v: it.nome },
            { t: 's', s: S_TESTO, v: it.dataScadenza ? formatDateExcel(it.dataScadenza) : '' },
            { t: 's', s: S_TESTO, v: it.dataRestituzione ? formatDateExcel(it.dataRestituzione) : '' }
        ];
    });

    var titolo = 'Scadenze firma digitale (non scadute) - esportate il ' + istanteExcel() +
        ' (' + list.length + ' scadenze)';
    var blob = creaXlsxListaBlob('Scadenze Firma', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Scadenze_Firma_Digitale', 'Scadenze firma digitale esportate');
}

// --- Verifiche antiriciclaggio ---
// Etichetta del soggetto: ragione sociale per le aziende, cognome e nome per le
// persone fisiche (il codice fiscale resta come ultima risorsa).
function getVerificaLabel(v) {
    if (!v) return '';
    if (v.tipo === 'azienda' || (v.ragione_sociale && !v.cognome && !v.nome)) {
        return String(v.ragione_sociale || v.codice_fiscale || '').trim();
    }
    var nome = [v.cognome, v.nome].filter(Boolean).join(' ').trim();
    return (nome || String(v.ragione_sociale || v.codice_fiscale || '')).trim();
}

// Confronto alfabetico italiano del soggetto: ignora maiuscole, accenti e
// spazi accidentali (dati inseriti in maiuscolo o con spazi di troppo restano
// comunque in ordine A-Z).
var verificheCollator = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
function chiaveSoggettoVerifica(v) {
    return getVerificaLabel(v).replace(/\s+/g, ' ').trim();
}

// Elenco in ordine alfabetico per soggetto; a parità di soggetto ordina per
// codice fiscale, così l'ordine è sempre stabile.
function ordinaVerifichePerLista(list) {
    return (list || []).slice().sort(function(a, b) {
        var cmp = verificheCollator.compare(chiaveSoggettoVerifica(a), chiaveSoggettoVerifica(b));
        if (cmp !== 0) return cmp;
        return verificheCollator.compare(String(a.codice_fiscale || ''), String(b.codice_fiscale || ''));
    });
}

// Scheda della verifica antiriciclaggio, condivisa da creazione e modifica.
// Il tipo scelto abilita i campi del soggetto: persona fisica usa cognome e
// nome, azienda usa la ragione sociale.
function verificaFormHtml(v) {
    var isAz = !!(v && v.tipo === 'azienda');
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') : '';
    };
    var dataVal = function(x) { return x ? String(x).slice(0, 10) : ''; };
    var html = '<form id="verificaForm" class="form-grid">';
    html += '<input type="hidden" id="vf_id" value="' + (v && v.id ? v.id : '') + '">';
    html += '<div class="scheda-duplicata-avviso full" id="vfAvvisoDuplicato" hidden></div>';
    html += '<div class="form-group full"><label>Tipo</label>';
    html += '<div class="radio-group" style="display:flex;gap:16px;margin-top:6px">';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="vf_tipo" value="pf"' + (!isAz ? ' checked' : '') + ' onchange="toggleVerificaType(this.value)"> Persona Fisica</label>';
    html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="vf_tipo" value="azienda"' + (isAz ? ' checked' : '') + ' onchange="toggleVerificaType(this.value)"> Azienda</label>';
    html += '</div></div>';
    html += '<div class="form-group"><label>Codice Fiscale <span class="req">*</span></label><input type="text" id="vf_cf" autocomplete="off" value="' + esc(v && v.codice_fiscale) + '" required></div>';
    html += '<div class="form-group" id="vfGrpCognome"><label>Cognome</label><input type="text" id="vf_cognome" autocomplete="off" value="' + esc(v && v.cognome) + '"></div>';
    html += '<div class="form-group" id="vfGrpNome"><label>Nome</label><input type="text" id="vf_nome" autocomplete="off" value="' + esc(v && v.nome) + '"></div>';
    html += '<div class="form-group" id="vfGrpRs"><label>Ragione Sociale</label><input type="text" id="vf_rs" autocomplete="off" value="' + esc(v && v.ragione_sociale) + '"></div>';
    // Il codice fascicolo identifica la pratica: formato AAAA/NNN (anno + numero a 3 cifre)
    html += '<div class="form-group"><label>Codice Fascicolo <span class="req">*</span></label><input type="text" id="vf_fascicolo" autocomplete="off" placeholder="AAAA/NNN" maxlength="8" title="Formato AAAA/NNN (es. 2026/001)" value="' + esc(v && v.codice_fascicolo) + '" required></div>';
    html += '<div class="form-group"><label>Data Prossima Verifica</label><input type="date" id="vf_data_prossima_verifica" autocomplete="off" value="' + dataVal(v && v.data_prossima_verifica) + '"></div>';
    // La Data Fine Monitoraggio viene riempita automaticamente a 5 anni dopo
    // la Data Fine Mandato, ma resta modificabile a mano.
    html += '<div class="form-group"><label>Data Fine Mandato</label><input type="date" id="vf_data_fine_mandato" autocomplete="off" onchange="aggiornaFineMonitoraggioDaMandato()" value="' + dataVal(v && v.data_fine_mandato) + '"></div>';
    html += '<div class="form-group"><label>Data Cessazione</label><input type="date" id="vf_data_cessazione" autocomplete="off" value="' + dataVal(v && v.data_cessazione) + '"></div>';
    html += '<div class="form-group"><label>Data Fine Monitoraggio</label><input type="date" id="vf_data_fine_monitoraggio" autocomplete="off" value="' + dataVal(v && v.data_fine_monitoraggio) + '"></div>';
    html += '<div class="form-group full"><label>Note</label><textarea id="vf_note">' + esc(v && v.note) + '</textarea></div>';
    html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
    html += '</form>';
    return html;
}

// Data Fine Monitoraggio automatica: quando l'utente inserisce la Data Fine
// Mandato, la Data Fine Monitoraggio diventa quella data + 5 anni.
function aggiornaFineMonitoraggioDaMandato() {
    var mandato = document.getElementById('vf_data_fine_mandato');
    var monitoraggio = document.getElementById('vf_data_fine_monitoraggio');
    if (!mandato || !monitoraggio || !mandato.value) return;
    var calcolata = addYearsToDateStr(mandato.value, 5);
    if (calcolata) monitoraggio.value = calcolata;
}

function getVerificaTipo() {
    var radio = document.querySelector('input[name="vf_tipo"]:checked');
    return radio ? radio.value : 'pf';
}

// Persona fisica / azienda: i campi del tipo non scelto vengono disabilitati
function toggleVerificaType(tipo) {
    var isAzienda = tipo === 'azienda';
    var cogEl = document.getElementById('vf_cognome');
    var nomEl = document.getElementById('vf_nome');
    var rsEl = document.getElementById('vf_rs');
    var grpCog = document.getElementById('vfGrpCognome');
    var grpNom = document.getElementById('vfGrpNome');
    var grpRs = document.getElementById('vfGrpRs');
    if (cogEl) cogEl.disabled = isAzienda;
    if (nomEl) nomEl.disabled = isAzienda;
    if (rsEl) rsEl.disabled = !isAzienda;
    if (grpCog) grpCog.style.opacity = isAzienda ? '0.4' : '1';
    if (grpNom) grpNom.style.opacity = isAzienda ? '0.4' : '1';
    if (grpRs) grpRs.style.opacity = isAzienda ? '1' : '0.4';
}

async function saveVerifica() {
    var id = parseInt((document.getElementById('vf_id') || {}).value) || 0;
    var tipo = getVerificaTipo();
    var cf = document.getElementById('vf_cf').value.trim().toUpperCase();
    var fascicolo = document.getElementById('vf_fascicolo').value.trim();
    if (!cf) {
        showToast('Inserisci il codice fiscale.', 'error');
        return;
    }
    if (!fascicolo) {
        showToast('Inserisci il codice fascicolo.', 'error');
        return;
    }
    if (!/^\d{4}\/\d{3}$/.test(fascicolo)) {
        showToast('Codice fascicolo: usa il formato AAAA/NNN (es. 2026/001).', 'error');
        return;
    }
    var isAzienda = tipo === 'azienda';
    var d = {
        tipo: tipo,
        codice_fiscale: cf,
        codice_fascicolo: fascicolo,
        cognome: isAzienda ? null : (document.getElementById('vf_cognome').value.trim() || null),
        nome: isAzienda ? null : (document.getElementById('vf_nome').value.trim() || null),
        ragione_sociale: isAzienda ? (document.getElementById('vf_rs').value.trim() || null) : null,
        data_prossima_verifica: document.getElementById('vf_data_prossima_verifica').value || null,
        data_fine_monitoraggio: document.getElementById('vf_data_fine_monitoraggio').value || null,
        data_cessazione: document.getElementById('vf_data_cessazione').value || null,
        data_fine_mandato: document.getElementById('vf_data_fine_mandato').value || null,
        note: (document.getElementById('vf_note') || {}).value ? document.getElementById('vf_note').value.trim() || null : null
    };

    // Scheda con gli stessi dati già presente in un'altra scheda: salvataggio
    // bloccato.
    if (trovaSchedaDuplicata('verifiche', d, id)) {
        showToast('Esiste già una verifica con questi dati: salvataggio bloccato.', 'error');
        return;
    }

    if (id) {
        var { error } = await db.from('verifiche_antiriciclaggio').update(d).eq('id', id);
        if (error) { console.error('Errore update verifica:', error); showToast('Errore salvataggio', 'error'); return; }
        var idx = appData.verifiche.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.verifiche[idx], d);
        chiudiSalvataggioVerifica();
        return;
    }

    await inserisciVerifica(d);
}

function chiudiSalvataggioVerifica() {
    closeModal();
    renderVerifiche();
    renderScadenzeAntiriciclaggio();
    showToast('Verifica salvata!', 'success');
}

// Inserimento della nuova verifica.
async function inserisciVerifica(d) {
    var { data, error } = await db.from('verifiche_antiriciclaggio').insert(d).select('id').single();
    if (error) { console.error('Errore insert verifica:', error); showToast('Errore salvataggio', 'error'); return; }
    appData.verifiche.push(Object.assign({ id: data.id }, d));
    chiudiSalvataggioVerifica();
}

async function deleteVerifica(id) {
    var { error } = await db.from('verifiche_antiriciclaggio').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.verifiche = appData.verifiche.filter(function(v) { return v.id !== id; });
    closeModal();
    renderVerifiche();
    renderScadenzeAntiriciclaggio();
    showToast('Verifica eliminata', 'info');
}

function renderVerifiche() {
    var tbody = document.getElementById('verificheTableBody');
    if (!tbody) return;
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
    };
    var list = ordinaVerifichePerLista(appData.verifiche);
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="table-empty-cell">Nessuna verifica presente</td></tr>';
        return;
    }
    // Data già passata: stessa icona di pericolo delle scadenze antiriciclaggio.
    // Vale per le due date di scadenza (prossima verifica e fine monitoraggio);
    // cessazione e fine mandato sono date di storia della pratica, non scadenze,
    // e restano senza icona.
    var cellaDataScadenza = function(data, titolo) {
        if (!data) return formatDate(data);
        var giorno = String(data).slice(0, 10);
        return (daysUntil(giorno) < 0 ? iconaScaduto(titolo) + ' ' : '') + formatDate(giorno);
    };
    tbody.innerHTML = list.map(function(v) {
        return '<tr>' +
            '<td><strong>' + esc(getVerificaLabel(v)) + '</strong></td>' +
            '<td>' + cellaDataScadenza(v.data_prossima_verifica, 'Prossima verifica scaduta') + '</td>' +
            '<td>' + cellaDataScadenza(v.data_fine_monitoraggio, 'Fine monitoraggio scaduta') + '</td>' +
            '<td>' + formatDate(v.data_cessazione) + '</td>' +
            '<td>' + formatDate(v.data_fine_mandato) + '</td>' +
            '<td><div class="td-actions">' +
            '<button type="button" data-action="view-verifica" data-id="' + v.id + '" title="Dettagli"><i class="fas fa-eye"></i></button>' +
            '</div></td></tr>';
    }).join('');
}

// Data Scadenza dell'elenco e dell'Archivio e suo tipo. La data è la Data fine
// monitoraggio quando questa è antecedente alla Data prossima verifica (il
// monitoraggio finisce prima della verifica), altrimenti è la Data prossima
// verifica. Il tipo dice quale delle due date è stata usata: "monitoraggio"
// oppure "verifica".
function getVerificaScadenzaInfo(v) {
    if (!v) return null;
    var pv = v.data_prossima_verifica ? String(v.data_prossima_verifica).slice(0, 10) : '';
    var fm = v.data_fine_monitoraggio ? String(v.data_fine_monitoraggio).slice(0, 10) : '';
    if (fm && (!pv || fm < pv)) return { data: fm, tipo: 'monitoraggio' };
    if (pv) return { data: pv, tipo: 'verifica' };
    return null;
}

// Data Scadenza mostrata nell'elenco e nell'Archivio (vedi getVerificaScadenzaInfo).
function getVerificaDataScadenza(v) {
    var info = getVerificaScadenzaInfo(v);
    return info ? info.data : '';
}

// Etichetta della colonna Tipo scadenza: dice se la Data scadenza è la Data
// prossima verifica oppure la Data fine monitoraggio.
function getVerificaTipoScadenzaLabel(v) {
    var info = getVerificaScadenzaInfo(v);
    if (!info) return '';
    return info.tipo === 'monitoraggio' ? 'Monitoraggio' : 'Prossima verifica';
}

// Scadenze delle verifiche antiriciclaggio: una riga per soggetto, con la Data
// scadenza (prossima verifica o fine monitoraggio). Le verifiche con la data già passata restano nell'elenco
// ma stanno in cima, dalla più recente alla più vecchia (e la data porta
// l'icona di pericolo). Le altre seguono in ordine crescente di data; le verifiche senza
// data vanno in fondo (data "-"), così l'elenco resta lo stesso della pagina
// Verifiche. A parità di data i soggetti sono in ordine alfabetico.
function ordinaScadenzeVerifichePerLista(list) {
    var oggi = toLocalDateStr(new Date());
    return (list || []).slice().sort(function(a, b) {
        var da = getVerificaDataScadenza(a);
        var db = getVerificaDataScadenza(b);
        var sa = !!da && da < oggi;
        var sb = !!db && db < oggi;
        if (sa !== sb) return sa ? -1 : 1;              // prima le scadute
        if (sa && sb && da !== db) return da < db ? 1 : -1; // scadute: dalla più recente
        if (!da && !db) return verificheCollator.compare(chiaveSoggettoVerifica(a), chiaveSoggettoVerifica(b));
        if (!da) return 1;
        if (!db) return -1;
        if (da !== db) return da < db ? -1 : 1;         // in scadenza: dalla più vicina
        return verificheCollator.compare(chiaveSoggettoVerifica(a), chiaveSoggettoVerifica(b));
    });
}

// Una verifica va nell'Archivio quando la sua Data scadenza è quella del
// monitoraggio (Data fine monitoraggio antecedente alla Data prossima verifica)
// ed è già passata: il monitoraggio è finito, quindi non è più una scadenza da
// tenere d'occhio.
function isVerificaInArchivio(v) {
    var info = getVerificaScadenzaInfo(v);
    if (!info || info.tipo !== 'monitoraggio') return false;
    return info.data < toLocalDateStr(new Date());
}

// Verifiche della tabella principale (Elenco scadenze): tutte tranne quelle
// con la data del monitoraggio già passata (che stanno nell'Archivio).
function getVerificheScadenzeAntiriciclaggio() {
    return (appData.verifiche || []).filter(function(v) { return !isVerificaInArchivio(v); });
}

// Verifiche dell'Archivio, dalla Data scadenza più recente alla più vecchia;
// a parità di data in ordine alfabetico.
function getVerificheArchivio() {
    return (appData.verifiche || []).filter(isVerificaInArchivio).slice().sort(function(a, b) {
        var da = getVerificaDataScadenza(a);
        var db = getVerificaDataScadenza(b);
        if (da !== db) return da < db ? 1 : -1;
        return verificheCollator.compare(chiaveSoggettoVerifica(a), chiaveSoggettoVerifica(b));
    });
}

// Riga condivisa dalle due tabelle: soggetto, codice fascicolo, data scadenza,
// tipo di scadenza (prossima verifica o monitoraggio) e azioni. L'Archivio non
// mostra la colonna Tipo scadenza (conTipo = false).
function scadenzaVerificaRowHtml(v, conTipo) {
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
    };
    var data = getVerificaDataScadenza(v);
    var tipoScadenza = getVerificaTipoScadenzaLabel(v);
    // Data già passata: stessa icona di pericolo delle altre liste. Nell'Archivio
    // le date sono passate per definizione, quindi l'icona si mostra solo
    // nell'elenco (dove le scadute convivono con le altre).
    var cellaData = data ? formatDate(data) : '-';
    if (data && conTipo !== false && daysUntil(data) < 0) {
        cellaData = iconaScaduto('Scadenza superata') + ' ' + cellaData;
    }
    return '<tr>' +
        '<td><strong>' + esc(getVerificaLabel(v)) + '</strong></td>' +
        '<td>' + esc(v.codice_fascicolo || '-') + '</td>' +
        '<td>' + cellaData + '</td>' +
        (conTipo === false ? '' : '<td>' + (tipoScadenza || '-') + '</td>') +
        '<td><div class="td-actions">' +
        '<button type="button" data-action="view-verifica" data-id="' + v.id + '" title="Visualizza verifica"><i class="fas fa-eye"></i></button>' +
        '<button type="button" data-action="edit-verifica" data-id="' + v.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
        '<button type="button" class="danger" data-action="delete-verifica" data-id="' + v.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
        '</div></td></tr>';
}

// Vista scelta nel menu a tendina: "elenco" (scadenze delle verifiche non
// ancora passate) oppure "archivio" (scadenze già passate).
function getVistaScadenzeAntiriciclaggio() {
    var sel = document.getElementById('filterVistaScadenzeAntiriciclaggio');
    return sel && sel.value === 'archivio' ? 'archivio' : 'elenco';
}

function renderScadenzeAntiriciclaggio() {
    // Il menu a tendina mostra una tabella per volta: "Elenco scadenze" o
    // "Archivio". Le due tabelle vengono comunque ridisegnate, così cambiando
    // vista i dati sono già aggiornati.
    var vista = getVistaScadenzeAntiriciclaggio();
    var mostraElenco = vista === 'elenco';
    var contElenco = document.getElementById('antiriciclaggioScadenze');
    var contArchivio = document.getElementById('antiriciclaggioMonitoraggioScaduto');
    if (contElenco) contElenco.style.display = mostraElenco ? '' : 'none';
    if (contArchivio) contArchivio.style.display = mostraElenco ? 'none' : '';

    var tbody = document.getElementById('scadenzeAntiriciclaggioTableBody');
    if (tbody) {
        var list = ordinaScadenzeVerifichePerLista(getVerificheScadenzeAntiriciclaggio());
        if (list.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="table-empty-cell">Nessuna scadenza presente</td></tr>';
        } else {
            tbody.innerHTML = list.map(function(v) {
                return scadenzaVerificaRowHtml(v);
            }).join('');
        }
    }
    renderScadenzeArchivio();
}

// Tabella dell'Archivio: verifiche con la data del monitoraggio già passata.
// La data mostrata è la Data fine monitoraggio (quella del monitoraggio).
function renderScadenzeArchivio() {
    var tbody = document.getElementById('scadenzeAntiriciclaggioMonitoraggioTableBody');
    if (!tbody) return;
    var list = getVerificheArchivio();
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="table-empty-cell">Nessuna scadenza archiviata</td></tr>';
        return;
    }
    tbody.innerHTML = list.map(function(v) {
        return scadenzaVerificaRowHtml(v, false);
    }).join('');
}

// Esportazione Excel della pagina Scadenze antiriciclaggio: esporta la vista
// scelta nel menu a tendina (Elenco scadenze oppure Archivio), con le stesse
// righe e lo stesso ordine della tabella a video.
function exportScadenzeAntiriciclaggioExcel() {
    var archivio = getVistaScadenzeAntiriciclaggio() === 'archivio';
    var list = archivio
        ? getVerificheArchivio()
        : ordinaScadenzeVerifichePerLista(getVerificheScadenzeAntiriciclaggio());
    if (list.length === 0) {
        showToast(archivio ? 'Nessuna scadenza archiviata da esportare' : 'Nessuna scadenza da esportare', 'error');
        return;
    }

    // Come a video: la colonna Tipo Scadenza c'è solo nell'Elenco, non
    // nell'Archivio.
    var COLONNE = archivio
        ? ['Soggetto', 'Codice Fascicolo', 'Data Scadenza']
        : ['Soggetto', 'Codice Fascicolo', 'Data Scadenza', 'Tipo Scadenza'];
    var LARGHEZZE = archivio ? [40, 18, 22] : [40, 18, 22, 20];

    var righeDati = list.map(function(v) {
        // La data è la Data scadenza mostrata nella lista (prossima verifica
        // oppure fine monitoraggio), sia nell'elenco sia nell'archivio.
        var data = getVerificaDataScadenza(v);
        var riga = [
            { t: 's', s: S_TESTO, v: getVerificaLabel(v) },
            { t: 's', s: S_TESTO, v: v.codice_fascicolo || '' },
            { t: 's', s: S_TESTO, v: data ? formatDateExcel(data) : '' }
        ];
        if (!archivio) riga.push({ t: 's', s: S_TESTO, v: getVerificaTipoScadenzaLabel(v) });
        return riga;
    });

    var titolo = 'Scadenze verifiche antiriciclaggio (' + (archivio ? 'archivio' : 'elenco') + ') - esportate il ' + istanteExcel() + ' (' + list.length + ' scadenze)';
    var blob = creaXlsxListaBlob(archivio ? 'Archivio' : 'Scadenze antiriciclaggio', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Scadenze_Antiriciclaggio_' + (archivio ? 'Archivio' : 'Elenco'), archivio ? 'Archivio scadenze esportato' : 'Elenco scadenze esportato');
}

function exportVerificheExcel() {
    var list = ordinaVerifichePerLista(appData.verifiche);
    if (list.length === 0) {
        showToast('Nessuna verifica da esportare', 'error');
        return;
    }

    var COLONNE = ['Tipo', 'Codice Fiscale', 'Cognome', 'Nome', 'Ragione Sociale', 'Codice Fascicolo', 'Prossima Verifica', 'Fine Monitoraggio', 'Cessazione', 'Fine Mandato', 'Note'];
    var LARGHEZZE = [14, 20, 22, 22, 34, 18, 18, 18, 16, 16, 40];

    var righeDati = list.map(function(v) {
        return [
            { t: 's', s: S_TESTO, v: v.tipo === 'azienda' ? 'Azienda' : 'Persona Fisica' },
            { t: 's', s: S_TESTO, v: v.codice_fiscale || '' },
            { t: 's', s: S_TESTO, v: v.cognome || '' },
            { t: 's', s: S_TESTO, v: v.nome || '' },
            { t: 's', s: S_TESTO, v: v.ragione_sociale || '' },
            { t: 's', s: S_TESTO, v: v.codice_fascicolo || '' },
            { t: 's', s: S_TESTO, v: v.data_prossima_verifica ? formatDateExcel(v.data_prossima_verifica) : '' },
            { t: 's', s: S_TESTO, v: v.data_fine_monitoraggio ? formatDateExcel(v.data_fine_monitoraggio) : '' },
            { t: 's', s: S_TESTO, v: v.data_cessazione ? formatDateExcel(v.data_cessazione) : '' },
            { t: 's', s: S_TESTO, v: v.data_fine_mandato ? formatDateExcel(v.data_fine_mandato) : '' },
            { t: 's', s: S_TESTO, v: v.note || '' }
        ];
    });

    var titolo = 'Elenco verifiche antiriciclaggio - esportate il ' + istanteExcel() + ' (' + list.length + ' verifiche)';
    var blob = creaXlsxListaBlob('Verifiche', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Verifiche_Antiriciclaggio', 'Elenco verifiche esportato');
}

// --- Promemoria ---
// Elenco ordinato per data più prossima: prima oggi e le date future dalla più
// vicina in avanti, poi le date passate dalla più recente alla più vecchia.
// Lo stato "Fatto" non influisce sull'ordine; i promemoria senza data vanno
// in fondo, dopo quelli datati.
function ordinaPromemoriaPerLista(list) {
    var oggi = toLocalDateStr(new Date());
    return (list || []).slice().sort(function(a, b) {
        var da = a.data_scadenza ? String(a.data_scadenza).slice(0, 10) : '';
        var db = b.data_scadenza ? String(b.data_scadenza).slice(0, 10) : '';
        if (!da && !db) return (a.descrizione || '').localeCompare(b.descrizione || '', 'it');
        if (!da) return 1;
        if (!db) return -1;
        var aPassata = da < oggi;
        var bPassata = db < oggi;
        if (aPassata !== bPassata) return aPassata ? 1 : -1;
        var cmp = aPassata ? db.localeCompare(da) : da.localeCompare(db);
        if (cmp !== 0) return cmp;
        return (a.descrizione || '').localeCompare(b.descrizione || '', 'it');
    });
}

// Riga delle tabelle della pagina Promemoria (promemoria da fare e finestra in
// basso con fatti, scaduti e senza scadenza): descrizione, scadenza, note e azioni.
function rigaPromemoria(p) {
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
    };
    var fatto = !!p.fatto;
    // Scaduto: ancora da fare ma con la data ormai passata. La riga non è più
    // rossa: lo segnala l'icona di pericolo accanto alla descrizione.
    var scaduto = !fatto && !!p.data_scadenza && daysUntil(String(p.data_scadenza).slice(0, 10)) < 0;
    var rowCls = fatto ? ' class="promemoria-fatto"' : '';
    return '<tr' + rowCls + '>' +
        '<td><strong>' + esc(p.descrizione || '-') + '</strong>' +
        (scaduto ? ' ' + iconaScaduto() : '') +
        (fatto ? ' <span class="promemoria-ok"><i class="fas fa-check"></i> OK</span>' : '') +
        '</td>' +
        '<td>' + formatDate(p.data_scadenza) + '</td>' +
        '<td>' + promemoriaCellaNote(p.note) + '</td>' +
        '<td><div class="td-actions">' +
        '<button type="button" data-action="view-promemoria" data-id="' + p.id + '" title="Visualizza"><i class="fas fa-eye"></i></button>' +
        '<button type="button" data-action="edit-promemoria" data-id="' + p.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
        '<button type="button" class="danger" data-action="delete-promemoria" data-id="' + p.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
        '</div></td></tr>';
}

function renderPromemoria() {
    var tbody = document.getElementById('promemoriaTableBody');
    if (!tbody) return;
    // In questa tabella stanno solo i promemoria ancora da fare con una data
    // non ancora passata, ordinati dalla scadenza più vicina: quelli fatti,
    // quelli scaduti e quelli senza data stanno nella finestra in basso
    // (renderPromemoriaFatti).
    var list = ordinaPromemoriaPerLista(appData.promemoria).filter(function(p) {
        if (!p.data_scadenza || p.fatto) return false;
        return daysUntil(String(p.data_scadenza).slice(0, 10)) >= 0;
    });
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="table-empty-cell">Nessun promemoria da fare</td></tr>';
    } else {
        tbody.innerHTML = list.map(rigaPromemoria).join('');
    }
    renderPromemoriaFatti();
}

// --- Promemoria fatti, scaduti e senza scadenza ---
// Elenco della finestra in basso della pagina Promemoria, sotto i promemoria da
// fare: raccoglie quelli con "Fatto" attivo, quelli scaduti (ancora da fare ma
// con la data ormai passata) e quelli senza data di scadenza. I fatti stanno
// sempre in cima, ordinati per data di scadenza (dalla più imminente alla meno
// imminente) e poi per descrizione; sotto gli scaduti, con lo stesso ordine,
// poi quelli senza data in ordine di descrizione. I fatti senza data chiudono
// il gruppo dei fatti.
function renderPromemoriaFatti() {
    var fatti = [];
    var scaduti = [];
    var senzaData = [];
    (appData.promemoria || []).forEach(function(p) {
        if (p.fatto) {
            fatti.push(p);
        } else if (!p.data_scadenza) {
            senzaData.push(p);
        } else if (daysUntil(String(p.data_scadenza).slice(0, 10)) < 0) {
            scaduti.push(p);
        }
    });
    var perDataEDescrizione = function(a, b) {
        var da = a.data_scadenza ? String(a.data_scadenza).slice(0, 10) : '';
        var db = b.data_scadenza ? String(b.data_scadenza).slice(0, 10) : '';
        if (da !== db) {
            if (!da) return 1;
            if (!db) return -1;
            return da.localeCompare(db);
        }
        return (a.descrizione || '').localeCompare(b.descrizione || '', 'it');
    };
    fatti.sort(perDataEDescrizione);
    scaduti.sort(perDataEDescrizione);
    senzaData.sort(function(a, b) {
        return (a.descrizione || '').localeCompare(b.descrizione || '', 'it');
    });
    var list = fatti.concat(scaduti, senzaData);
    // L'elenco sta nella finestra in basso della pagina Promemoria
    if (paginaAttiva() === 'promemoria') {
        renderDettaglioPromemoria('Promemoria fatti, scaduti e senza scadenza',
            ['Descrizione', 'Scadenza', 'Note', 'Azioni'],
            list.map(rigaPromemoria),
            'Nessun promemoria fatto, scaduto o senza scadenza');
    }
}

function promemoriaFormHtml(p) {
    var esc = function(x) {
        return x ? String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
    };
    var dataVal = function(x) { return x ? String(x).slice(0, 10) : ''; };
    var html = '<form id="promemoriaForm" class="form-grid">';
    html += '<input type="hidden" id="pr_id" value="' + (p && p.id ? p.id : '') + '">';
    html += '<div class="form-group full"><label>Descrizione <span class="req">*</span></label><input type="text" id="pr_descrizione" autocomplete="off" value="' + esc(p && p.descrizione) + '" required></div>';
    html += '<div class="form-group"><label>Scadenza</label><input type="date" id="pr_scadenza" autocomplete="off" data-scadenza-originale="' + dataVal(p && p.data_scadenza) + '" value="' + dataVal(p && p.data_scadenza) + '"></div>';
    html += '<div class="form-group"><label>Fatto</label><label class="radio-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:8px"><input type="checkbox" id="pr_fatto"' + (p && p.fatto ? ' checked' : '') + '> Fatto</label></div>';
    html += '<div class="form-group full"><label>Note</label><textarea id="pr_note">' + esc(p && p.note) + '</textarea></div>';
    html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
    html += '</form>';
    return html;
}

async function savePromemoria() {
    var id = parseInt((document.getElementById('pr_id') || {}).value) || 0;
    var descrizione = document.getElementById('pr_descrizione').value.trim();
    var dataScadenza = document.getElementById('pr_scadenza').value || null;
    var note = document.getElementById('pr_note').value.trim() || null;
    var fattoEl = document.getElementById('pr_fatto');
    var fatto = fattoEl && fattoEl.checked ? 1 : 0;
    if (!descrizione) {
        showToast('Inserisci la descrizione del promemoria.', 'error');
        return;
    }
    // Se la data di scadenza di un promemoria già "Fatto" cambia, il promemoria
    // torna da fare: la casella Fatto si toglie in automatico.
    if (id) {
        var esistentePr = (appData.promemoria || []).find(function(x) { return x.id === id; });
        if (esistentePr && esistentePr.fatto && String(esistentePr.data_scadenza || '').slice(0, 10) !== String(dataScadenza || '')) {
            fatto = 0;
        }
    }
    var dati = {
        descrizione: descrizione,
        data_scadenza: dataScadenza,
        fatto: fatto,
        note: note
    };
    if (id) {
        var upd = await db.from('promemoria').update(dati).eq('id', id);
        if (upd.error) {
            console.error('Errore update promemoria:', upd.error);
            showToast('Errore salvataggio promemoria', 'error');
            return;
        }
        var idx = appData.promemoria.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.promemoria[idx], dati);
    } else {
        var ins = await db.from('promemoria').insert(dati).select('id').single();
        if (ins.error) {
            console.error('Errore insert promemoria:', ins.error);
            showToast('Errore salvataggio promemoria', 'error');
            return;
        }
        appData.promemoria.push({ id: ins.data.id, ...dati });
    }
    closeModal();
    renderPromemoria();
    renderGeneralePromemoria();
    renderNotifications();
    showToast(id ? 'Promemoria aggiornato!' : 'Promemoria salvato!', 'success');
}

async function deletePromemoria(id) {
    var { error } = await db.from('promemoria').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.promemoria = appData.promemoria.filter(function(p) { return p.id !== id; });
    closeModal();
    renderPromemoria();
    renderGeneralePromemoria();
    renderNotifications();
    showToast('Promemoria eliminato', 'info');
}

async function togglePromemoria(id) {
    var p = (appData.promemoria || []).find(function(x) { return x.id === id; });
    if (!p) return;
    var nuovo = p.fatto ? 0 : 1;
    var { error } = await db.from('promemoria').update({ fatto: nuovo }).eq('id', id);
    if (error) {
        showToast('Errore aggiornamento promemoria: ' + error.message, 'error');
        renderPromemoria();
        renderGeneralePromemoria();
        return;
    }
    p.fatto = nuovo;
    renderPromemoria();
    renderGeneralePromemoria();
    renderNotifications();
}

// Scadenze dei marchi: una riga per ogni marchio con data di scadenza, con
// la stessa impostazione della pagina Scadenze delle deleghe.
// La lista (filtrata per stato e ordinata come in tabella) è condivisa con
// l'esportazione Excel: il file contiene esattamente ciò che si vede.
function getScadenzeMarchiFiltrate() {
    var items = [];
    (appData.marchi || []).forEach(function(m) {
        if (!m.data_scadenza) return;
        var data = String(m.data_scadenza).slice(0, 10);
        items.push({
            id: m.id,
            numero: m.numero_identificativo || '-',
            soggetto: getMarchioLabel(m),
            data: data,
            giorni: daysUntil(data)
        });
    });

    // Filtro di stato (Non scadute / Scadute / Tutte)
    var statoSel = document.getElementById('filterMarchioScadenzaStato');
    var statoFiltro = statoSel ? statoSel.value : 'future';
    if (statoFiltro === 'future') {
        items = items.filter(function(it) { return it.giorni >= 0; });
    } else if (statoFiltro === 'scadute') {
        items = items.filter(function(it) { return it.giorni < 0; });
    }

    // Ordine: dalla scadenza più prossima a quella più vecchia. Prima le
    // scadenze non ancora passate dalla più vicina in avanti, poi quelle
    // passate dalla più recente alla più vecchia.
    items.sort(function(a, b) {
        // Oggi (0 giorni) non è ancora scaduta: è la scadenza più prossima
        var aPassata = a.giorni < 0;
        var bPassata = b.giorni < 0;
        if (aPassata !== bPassata) return aPassata ? 1 : -1;
        var cmp = aPassata
            ? b.data.localeCompare(a.data)
            : a.data.localeCompare(b.data);
        if (cmp !== 0) return cmp;
        cmp = a.soggetto.localeCompare(b.soggetto, 'it');
        if (cmp !== 0) return cmp;
        return a.numero.localeCompare(b.numero, 'it', { numeric: true });
    });
    return items;
}

function renderScadenzeMarchi() {
    var tbody = document.getElementById('scadenzeMarchiTableBody');
    if (!tbody) return;

    var marchi = appData.marchi || [];

    // Statistiche: marchi non scaduti (senza data o con data futura, senza
    // limite di giorni) e marchi scaduti; totale marchi
    var nonScaduti = marchi.filter(function(m) {
        return !m.data_scadenza || daysUntil(String(m.data_scadenza).slice(0, 10)) >= 0;
    }).length;
    var scaduti = marchi.filter(function(m) {
        return !!m.data_scadenza && daysUntil(String(m.data_scadenza).slice(0, 10)) < 0;
    }).length;
    var setTxt = function(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('statMarchiNonScaduti', nonScaduti);
    setTxt('statMarchiScadute', scaduti);
    setTxt('statMarchiTotale', marchi.length);

    // Lista filtrata per lo stato scelto e ordinata come in tabella
    var items = getScadenzeMarchiFiltrate();

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4"><div class="empty-state"><i class="fas fa-calendar"></i><p>Nessuna scadenza trovata</p></div></td></tr>';
        return;
    }

    tbody.innerHTML = items.map(function(it) {
        var rowCls = it.giorni < 0 ? ' class="alert-scaduta"' : (it.giorni <= 30 ? ' class="alert-in-scadenza"' : '');
        // Colonne: Soggetto, Data Scadenza, N. Identificativo, Azioni
        return '<tr' + rowCls + '>' +
            '<td>' + it.soggetto + '</td>' +
            '<td>' + formatDate(it.data) + '</td>' +
            '<td><strong>' + it.numero + '</strong></td>' +
            '<td><div class="td-actions"><button type="button" data-action="view-marchio" data-id="' + it.id + '" title="Dettagli"><i class="fas fa-eye"></i></button></div></td>' +
            '</tr>';
    }).join('');
}

async function refreshPage(page) {
    switch (page) {
        case 'contratti': await renderContratti(); break;
        case 'scadenze': await renderScadenze(); break;
        case 'generale': renderGenerale(); break;
        case 'deleghe': renderDeleghe(); break;
        case 'scadenze-deleghe': renderScadenzeDeleghe(); break;
        case 'marchi': renderMarchi(); break;
        case 'firma-digitale': renderServiziFirma(); break;
        case 'scadenze-firma-digitale': renderScadenzeFirma(); break;
        case 'scadenze-marchi': renderScadenzeMarchi(); break;
        case 'promemoria': renderPromemoria(); break;
        case 'antiriciclaggio': renderVerifiche(); break;
        case 'scadenze-antiriciclaggio': renderScadenzeAntiriciclaggio(); break;

    }
    // Le notifiche vengono ricalcolate a ogni navigazione/aggiornamento:
    // dopo una modifica al contratto (es. nuova data di scadenza) il badge
    // del campanello si aggiorna subito, senza dover ricaricare la pagina.
    renderNotifications();
}

// --- Event Delegation ---
document.addEventListener('click', function(e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var id = parseInt(btn.getAttribute('data-id')) || 0;
    switch (action) {
        case 'new-contratto': openModal('newContratto'); break;
        case 'edit-contratto': openModal('editContratto', id); break;
        case 'delete-contratto': openModal('deleteContrattoConfirm', id); break;
        case 'view-contratto': openModal('viewContratto', id); break;
        case 'pdf-contratto': generateContrattoPdf(id); break;

        case 'new-inquilino': openModal('newInquilino'); break;
        case 'complete-scadenza': openModal('completaScadenza', id); break;
        case 'generate-f24': generateF24Pdf(id); break;
        case 'restore-scadenza': openModal('ripristinaScadenzaConfirm', id); break;
        case 'confirm-restore-scadenza': ripristinaScadenza(id); break;

        case 'export-persone-excel': exportPersoneExcel(); break;
        case 'toggle-generale-section': toggleGeneraleSection(btn); break;
        case 'new-delega': openModal('newDelega'); break;
        case 'edit-delega': openModal('editDelega', id); break;
        case 'view-delega': openModal('viewDelega', id); break;
        case 'delete-delega': openModal('deleteDelegaConfirm', id); break;
        case 'confirm-delete-delega': deleteDelega(id); break;
        case 'new-marchio': openModal('newMarchio'); break;
        case 'edit-marchio': openModal('editMarchio', id); break;
        case 'view-marchio': openModal('viewMarchio', id); break;
        case 'delete-marchio': openModal('deleteMarchioConfirm', id); break;
        case 'confirm-delete-marchio': deleteMarchio(id); break;
        case 'new-verifica': openModal('newVerifica'); break;
        case 'view-verifica': openModal('viewVerifica', id); break;
        case 'edit-verifica': openModal('editVerifica', id); break;
        case 'delete-verifica': openModal('deleteVerificaConfirm', id); break;
        case 'confirm-delete-verifica': deleteVerifica(id); break;
        // Firma digitale - ADE - SPID - CIE - Tessera Sanitaria: il pulsante di
        // inserimento apre la finestra con i riquadri dei servizi.
        case 'new-servizio-firma': openModal('newServizioFirma'); break;
        case 'view-servizio-firma': openModal('viewServizioFirma', id); break;
        case 'edit-servizio-firma': openModal('editServizioFirma', id); break;
        case 'delete-servizio-firma': openModal('deleteServizioFirmaConfirm', id); break;
        case 'confirm-delete-servizio-firma': deleteServizioFirma(id); break;
        case 'add-ade-rs': aggiungiRigaRagioneSociale(); break;
        case 'remove-ade-rs': rimuoviRigaRagioneSociale(btn); break;
        case 'export-verifiche-excel': exportVerificheExcel(); break;
        case 'export-scadenze-antiriciclaggio-excel': exportScadenzeAntiriciclaggioExcel(); break;
        case 'export-marchi-excel': exportMarchiExcel(); break;
        case 'export-scadenze-marchi-excel': exportScadenzeMarchiExcel(); break;
        case 'export-promemoria-excel': exportPromemoriaExcel(); break;
        case 'new-promemoria': openModal('newPromemoria'); break;
        case 'view-promemoria': openModal('viewPromemoria', id); break;
        case 'edit-promemoria': openModal('editPromemoria', id); break;
        case 'delete-promemoria': openModal('deletePromemoriaConfirm', id); break;
        case 'confirm-delete-promemoria': deletePromemoria(id); break;
        case 'toggle-promemoria': togglePromemoria(id); break;
        case 'export-deleghe-excel': exportDelegheExcel(); break;
        case 'export-servizi-firma-excel': exportServiziFirmaExcel(); break;
        case 'export-scadenze-firma-excel': exportScadenzeFirmaExcel(); break;
        case 'export-scadenze-excel': exportScadenzeExcel(); break;
        case 'export-generale-excel': exportGeneraleExcel(); break;
        case 'export-scadenze-deleghe-excel': exportScadenzeDelegheExcel(); break;
        case 'new-persona': openModal('newPersona'); break;
        case 'edit-persona': openModal('editPersona', id); break;
        case 'delete-persona': openModal('deletePersonaConfirm', id); break;
        case 'confirm-delete-persona': deletePersona(id); break;
        case 'export-immobili-excel': exportImmobiliExcel(); break;
        case 'new-immobile': openModal('newImmobile'); break;
        case 'edit-immobile': openModal('editImmobile', id); break;
        case 'delete-immobile': openModal('deleteImmobileConfirm', id); break;
        case 'confirm-delete-immobile': deleteImmobile(id); break;

        case 'close-modal': closeModal(); break;
    }
});

// --- Sidebar & Theme ---
document.getElementById('menuToggle').addEventListener('click', function() {
    document.getElementById('sidebar').classList.toggle('open');
});
document.getElementById('sidebarClose').addEventListener('click', closeSidebar);
document.querySelectorAll('.nav-item').forEach(function(item) {
    item.addEventListener('click', function(e) {
        e.preventDefault();
        navigateTo(item.dataset.page);
    });
});
// Apertura/chiusura delle tendine del menu laterale
document.querySelectorAll('.sidebar-nav .nav-group-title').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
        e.preventDefault();
        toggleNavGroup(btn);
    });
});
var isDark = localStorage.getItem('theme') === 'dark';
if (isDark) document.documentElement.setAttribute('data-theme', 'dark');
document.getElementById('themeToggle').addEventListener('click', function() {
    isDark = !isDark;
    if (isDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.querySelector('#themeToggle i').className = 'fas fa-sun';
    } else {
        document.documentElement.removeAttribute('data-theme');
        document.querySelector('#themeToggle i').className = 'fas fa-moon';
    }
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
});

// --- Notifications ---
// Il pannello non ha più i pulsanti ✓ ("Segna come letta") e ✕ ("Elimina"):
// l'utente apre il pannello, legge le notifiche e alla CHIUSURA del pannello
// le notifiche che ha visto vengono eliminate in automatico (vedi
// eliminaNotificheMostrate). Il pannello si chiude cliccando di nuovo sulla
// campanella oppure in qualunque punto della pagina fuori dal pannello.
function chiudiPannelloNotifiche() {
    var panel = document.getElementById('notifPanel');
    var eraAperto = panel.classList.contains('show');
    panel.classList.remove('show');
    // Le notifiche vengono eliminate solo se il pannello era davvero aperto:
    // un click qualsiasi con il pannello chiuso non tocca nulla.
    if (eraAperto) eliminaNotificheMostrate();
}
document.getElementById('notifBtn').addEventListener('click', function(e) {
    e.stopPropagation();
    var panel = document.getElementById('notifPanel');
    if (panel.classList.contains('show')) chiudiPannelloNotifiche();
    else panel.classList.add('show');
});
document.addEventListener('click', chiudiPannelloNotifiche);
document.getElementById('notifPanel').addEventListener('click', function(e) {
    e.stopPropagation();
});

// --- Backup dei dati ---
// Il pulsante scarica il backup completo del database in un unico file .sql
// (tutte le tabelle, tutti i dati e i trigger), pronto per il ripristino.
// Il file arriva dal server tramite fetch, cosi' un errore (MySQL spento,
// ecc.) diventa un avviso invece di far aprire nel browser una pagina di errore.
function nomeFileDaRisposta(resp) {
    var cd = resp.headers.get('Content-Disposition') || '';
    var m = /filename="?([^"]+)"?/.exec(cd);
    return m ? m[1] : '';
}

async function effettuaBackup() {
    var btn = document.getElementById('backupBtn');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
        var resp = await fetch('/api/backup/sql');
        if (!resp.ok) {
            var msg = 'Backup non eseguito.';
            try {
                var j = await resp.json();
                if (j && j.error) msg = j.error;
            } catch (e) { /* risposta non JSON */ }
            showToast(msg, 'error', 8000);
            return;
        }

        // Il nome del file lo suggerisce il server
        var nome = nomeFileDaRisposta(resp) || 'backup_gestione_contratti_affitto.sql';
        var blob = await resp.blob();
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = nome;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Backup completato: il file ' + nome + ' e\' nella cartella Download.', 'success', 8000);
    } catch (e) {
        showToast('Impossibile contattare il server per il backup.', 'error', 8000);
    } finally {
        btn.disabled = false;
    }
}

document.getElementById('backupBtn').addEventListener('click', effettuaBackup);

// --- Sidebar Shortcuts: Anagrafiche & Immobili ---
document.getElementById('btnAnagrafiche').addEventListener('click', function() {
    openModal('listaPersone');
});
document.getElementById('btnImmobili').addEventListener('click', function() {
    openModal('listaImmobili');
});

// --- Filter Modal ---
function closeFilterModal() {
    document.getElementById('filterModalOverlay').classList.remove('active');
}

// --- Filter Autocomplete ---
function setupFilterAutocomplete(inputEl, getValues, onPick, opts) {
    // Disabilita i suggerimenti nativi del browser (es. Firefox) che si
    // sovrappongono a quelli del programma.
    inputEl.setAttribute('autocomplete', 'off');
    // Ancoraggio corretto della lista suggerimenti sotto il campo
    inputEl.parentNode.style.position = 'relative';
    opts = opts || {};
    // Idempotent binding: remove a previously attached handler and the old
    // suggestions container so reopening the modal never stacks listeners.
    if (inputEl.__filterHandler) inputEl.removeEventListener('input', inputEl.__filterHandler);
    if (inputEl.__blurHandler) inputEl.removeEventListener('blur', inputEl.__blurHandler);
    var existing = inputEl.parentNode.querySelector('.imm-suggestions');
    if (existing) existing.remove();

    var suggestionsEl = document.createElement('div');
    suggestionsEl.className = 'imm-suggestions';
    inputEl.parentNode.appendChild(suggestionsEl);

    // Escape text so DB values can't break the innerHTML markup.
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function toLabel(item) {
        return String((typeof item === 'string') ? item : (item ? item.label : '')).trim();
    }

    inputEl.__blurHandler = function() {
        setTimeout(function() { suggestionsEl.classList.remove('show'); }, 200);
    };
    inputEl.addEventListener('blur', inputEl.__blurHandler);

    inputEl.__filterHandler = function() {
        var val = inputEl.value.trim().toUpperCase();
        if (val.length < 1) { suggestionsEl.classList.remove('show'); return; }
        var items = getValues() || [];
        var seen = {};
        var matches = [];
        items.forEach(function(item) {
            var label = toLabel(item);
            // Dedupe by the displayed value (o da una chiave personalizzata
            // come l'id del record) così ogni anagrafica/immobile diverso
            // compare anche se ha lo stesso testo di un altro.
            if (label.length > 0 && label.toUpperCase().indexOf(val) === 0) {
                var key = opts.dedupeKey ? opts.dedupeKey(item) : label.toUpperCase();
                if (!seen[key]) {
                    seen[key] = true;
                    matches.push(item);
                }
            }
        });
        // Suggerimenti in ordine alfabetico (ignora maiuscole e accenti).
        // Per gli indirizzi opts.sortLabel rimuove il tipo di strada iniziale
        // (Via, Piazza, Corso, ...) così l'ordine segue il nome della strada.
        // A parità di etichetta (più immobili con lo stesso foglio/particella/
        // sub) si ordina per il sottotitolo, cioè indirizzo e dati catastali.
        function subOf(item) {
            return (item && typeof item === 'object' && item.sub) ? String(item.sub) : '';
        }
        matches.sort(function(a, b) {
            var la = opts.sortLabel ? opts.sortLabel(toLabel(a)) : toLabel(a);
            var lb = opts.sortLabel ? opts.sortLabel(toLabel(b)) : toLabel(b);
            var cmp = la.localeCompare(lb, 'it', { sensitivity: 'base' });
            if (cmp === 0) cmp = subOf(a).localeCompare(subOf(b), 'it', { sensitivity: 'base' });
            return cmp;
        });
        if (matches.length === 0) { suggestionsEl.classList.remove('show'); return; }
        suggestionsEl.innerHTML = matches.map(function(item, i) {
            var label = toLabel(item);
            var sub = (typeof item === 'object' && item.sub) ? '<div class="imm-suggestion-cad">' + esc(item.sub) + '</div>' : '';
            return '<div class="imm-suggestion-item" data-idx="' + i + '"><div class="imm-suggestion-addr">' + esc(label) + '</div>' + sub + '</div>';
        }).join('');
        suggestionsEl.classList.add('show');

        suggestionsEl.querySelectorAll('.imm-suggestion-item').forEach(function(el, idx) {
            el.addEventListener('click', function() {
                var item = matches[idx];
                inputEl.value = toLabel(item);
                suggestionsEl.classList.remove('show');
                if (onPick && typeof item === 'object' && item.data) onPick(item.data);
            });
        });
    };
    inputEl.addEventListener('input', inputEl.__filterHandler);
}

function openFilterModal() {
    var overlay = document.getElementById('filterModalOverlay');
    overlay.classList.add('active');
    // La finestrella si apre sempre dall'inizio (scroll in alto)
    var fm = overlay.querySelector('.filter-modal');
    if (fm) fm.scrollTop = 0;
    var fmb = overlay.querySelector('.filter-modal-body');
    if (fmb) fmb.scrollTop = 0;
    setupFilterInputs();
}

function setupFilterInputs() {
    // The suggestions draw from the FULL tables, not only the people/immobili
    // already attached to a contract. This way any record present in the
    // anagrafica / immobili is always suggested, even if it is not yet used
    // by a contract.
    var persone = appData.persone;
    var immobili = appData.immobili;
    var contratti = appData.contratti;

    // Suggerimenti "a blocco" come nella sezione Immobile del form contratto:
    // digitando in un campo compaiono TUTTE le anagrafiche/immobili che
    // corrispondono a quel campo; selezionandone una si compilano tutti i
    // campi della sezione.

    // --- Persone (Locatore / Conduttore) ---
    // Ogni suggerimento è una persona: etichetta = valore del campo digitato,
    // sottotitolo = nome completo + codice fiscale.
    function personeSugg(fieldKey) {
        return persone.map(function(p) {
            var v = p[fieldKey];
            if (v == null || String(v).trim() === '') return null;
            var label = String(v).trim();
            var parts = [];
            var full = getPersonaLabelShort(p);
            if (full && full !== label) parts.push(full);
            if (p.codice_fiscale) parts.push('CF: ' + p.codice_fiscale);
            return { label: label, sub: parts.join(' · '), data: p };
        }).filter(Boolean);
    }
    function setupPersonFilter(inputId, fieldKey, onPick) {
        setupFilterAutocomplete(document.getElementById(inputId), function() { return personeSugg(fieldKey); }, onPick, {
            dedupeKey: function(item) { return item.data.id; }
            // Ordinamento alfabetico sul valore del campo; a parità usa il
            // nome completo mostrato sotto (es. "Maria Rossi", "Luca Rossi")
        });
    }
    function fillLocatoreFilter(p) {
        document.getElementById('ffLocNome').value = p.nome || '';
        document.getElementById('ffLocCognome').value = p.cognome || '';
        document.getElementById('ffLocCF').value = p.codice_fiscale || '';
        document.getElementById('ffLocRS').value = p.ragione_sociale || '';
    }
    function fillConduttoreFilter(p) {
        document.getElementById('ffConNome').value = p.nome || '';
        document.getElementById('ffConCognome').value = p.cognome || '';
        document.getElementById('ffConCF').value = p.codice_fiscale || '';
        document.getElementById('ffConRS').value = p.ragione_sociale || '';
    }

    // Locatore
    setupPersonFilter('ffLocNome', 'nome', fillLocatoreFilter);
    setupPersonFilter('ffLocCognome', 'cognome', fillLocatoreFilter);
    setupPersonFilter('ffLocCF', 'codice_fiscale', fillLocatoreFilter);
    setupPersonFilter('ffLocRS', 'ragione_sociale', fillLocatoreFilter);

    // Conduttore
    setupPersonFilter('ffConNome', 'nome', fillConduttoreFilter);
    setupPersonFilter('ffConCognome', 'cognome', fillConduttoreFilter);
    setupPersonFilter('ffConCF', 'codice_fiscale', fillConduttoreFilter);
    setupPersonFilter('ffConRS', 'ragione_sociale', fillConduttoreFilter);

    // --- Immobile ---
    // Ogni suggerimento è un immobile: etichetta = valore del campo digitato,
    // sottotitolo = indirizzo completo + dati catastali; selezionandolo si
    // compila l'intero blocco immobile.
    function immobileSugg(fieldKey) {
        // Ogni campo catastale si filtra con i valori già inseriti negli altri
        // campi del filtro, in qualunque ordine siano stati compilati.
        var valoriCatastali = {
            foglio: (document.getElementById('ffFoglio') || {}).value || '',
            particella: (document.getElementById('ffParticella') || {}).value || '',
            sub: (document.getElementById('ffSub') || {}).value || ''
        };
        return immobili.map(function(i) {
            if (!catastaleCompatibile(i, fieldKey, valoriCatastali)) return null;
            var v = i[fieldKey];
            if (v == null || String(v).trim() === '') return null;
            var cad = [i.foglio ? ('Fg.' + i.foglio) : '', i.particella ? ('Part.' + i.particella) : '', i.sub ? ('Sub ' + i.sub) : ''].filter(Boolean).join(' - ');
            var ind = i.indirizzo ? i.indirizzo : '';
            var cit = i.citta ? i.citta : '';
            var sub = ind + (ind && cit ? ', ' : '') + cit;
            if (sub && cad) sub += ' · ' + cad;
            if (!sub) sub = cad;
            // Nel campo Città i suggerimenti mostrano solo il nome della città,
            // senza indirizzo e dati catastali dell'immobile sotto.
            if (fieldKey === 'citta') sub = '';
            return { label: String(v).trim(), sub: sub, data: i };
        }).filter(Boolean);
    }
    function setupImmobileFilter(inputId, fieldKey) {
        // Ogni valore compare una sola volta nei suggerimenti (stesso indirizzo,
        // città, foglio, particella o sub anche se appartiene a più immobili):
        // si deduplica sul valore mostrato, non sul singolo immobile.
        var opts = {};
        // Per il campo indirizzo ordina per nome della strada (senza il tipo iniziale)
        if (fieldKey === 'indirizzo') opts.sortLabel = indirizzoSortLabel;
        // Scegliendo una città si compila solo il campo Città del filtro: gli
        // altri campi (indirizzo, foglio, particella, sub) restano invariati.
        var onPick = fieldKey === 'citta'
            ? function(i) { document.getElementById('ffCitta').value = i.citta || ''; }
            : fillImmobileFilter;
        setupFilterAutocomplete(document.getElementById(inputId), function() { return immobileSugg(fieldKey); }, onPick, opts);
    }
    function fillImmobileFilter(i) {
        document.getElementById('ffIndirizzo').value = i.indirizzo || '';
        document.getElementById('ffCitta').value = i.citta || '';
        document.getElementById('ffFoglio').value = i.foglio || '';
        document.getElementById('ffParticella').value = i.particella || '';
        document.getElementById('ffSub').value = i.sub || '';
    }
    setupImmobileFilter('ffIndirizzo', 'indirizzo');
    setupImmobileFilter('ffCitta', 'citta');
    setupImmobileFilter('ffFoglio', 'foglio');
    setupImmobileFilter('ffParticella', 'particella');
    setupImmobileFilter('ffSub', 'sub');

    // Identificativo
    setupFilterAutocomplete(document.getElementById('ffIdentificativo'),
        function() { return contratti.map(function(c) { return { label: c.identificativo }; }); }, null);
}

function resetFilterModal() {
    document.getElementById('ffLocCF').value = '';
    document.getElementById('ffLocRS').value = '';
    document.getElementById('ffLocCognome').value = '';
    document.getElementById('ffLocNome').value = '';
    document.getElementById('ffConCF').value = '';
    document.getElementById('ffConRS').value = '';
    document.getElementById('ffConCognome').value = '';
    document.getElementById('ffConNome').value = '';
    document.getElementById('ffIndirizzo').value = '';
    document.getElementById('ffCitta').value = '';
    document.getElementById('ffFoglio').value = '';
    document.getElementById('ffParticella').value = '';
    document.getElementById('ffSub').value = '';
    document.getElementById('ffIdentificativo').value = '';
    document.getElementById('ffDecoDa').value = '';
    document.getElementById('ffScadA').value = '';
    document.getElementById('ffDataChiusura').value = '';
}

function applyFilterModal() {
    var f = appData.contratti.slice();

    function matchField(val, filterVal) {
        if (!filterVal) return true;
        return val && val.toLowerCase() === filterVal.toLowerCase();
    }

    // Locatore (check all locatori of the contract)
    var locNome = document.getElementById('ffLocNome').value;
    var locCognome = document.getElementById('ffLocCognome').value;
    var locCF = document.getElementById('ffLocCF').value;
    var locRS = document.getElementById('ffLocRS').value;
    // Il filtro locatore si applica solo se almeno un campo e' compilato:
    // altrimenti un contratto senza locatori verrebbe sempre escluso.
    if (locNome || locCognome || locCF || locRS) {
        f = f.filter(function(c) {
            var locs = getLocatoriByContratto(c.id);
            if (locs.length === 0) return false;
            return locs.some(function(p) {
                return matchField(p.nome, locNome) && matchField(p.cognome, locCognome) && matchField(p.codice_fiscale, locCF) && matchField(p.ragione_sociale, locRS);
            });
        });
    }

    // Conduttore (check all conduttori of the contract)
    var conNome = document.getElementById('ffConNome').value;
    var conCognome = document.getElementById('ffConCognome').value;
    var conCF = document.getElementById('ffConCF').value;
    var conRS = document.getElementById('ffConRS').value;
    // Come per il locatore: si filtra solo se almeno un campo e' compilato.
    if (conNome || conCognome || conCF || conRS) {
        f = f.filter(function(c) {
            var conds = getConduttoriByContratto(c.id);
            if (conds.length === 0) return false;
            return conds.some(function(p) {
                return matchField(p.nome, conNome) && matchField(p.cognome, conCognome) && matchField(p.codice_fiscale, conCF) && matchField(p.ragione_sociale, conRS);
            });
        });
    }

    // Immobile
    var indirizzo = document.getElementById('ffIndirizzo').value;
    var citta = document.getElementById('ffCitta').value;
    var foglio = document.getElementById('ffFoglio').value;
    var particella = document.getElementById('ffParticella').value;
    var sub = document.getElementById('ffSub').value;
    // Il filtro immobile si applica solo se almeno un campo e' compilato:
    // cosi' un contratto senza immobili (etichetta "N/A") non viene piu'
    // escluso dal filtro quando l'utente non sta cercando un immobile.
    if (indirizzo || citta || foglio || particella || sub) {
        f = f.filter(function(c) {
            // Corrisponde se ALMENO UNO degli immobili del contratto soddisfa i filtri
            var imms = getImmobiliRelsByContratto(c.id);
            if (imms.length === 0) return false;
            return imms.some(function(i) {
                return matchField(i.indirizzo, indirizzo) && matchField(i.citta, citta) && matchField(i.foglio, foglio) && matchField(i.particella, particella) && matchField(i.sub, sub);
            });
        });
    }

    // Contratto
    var ident = document.getElementById('ffIdentificativo').value;
    var dChi = document.getElementById('ffDataChiusura').value;
    var dDecoDa = document.getElementById('ffDecoDa').value;
    var dScadA = document.getElementById('ffScadA').value;
    f = f.filter(function(c) {
        // Identificativo
        if (!matchField(c.identificativo, ident)) return false;
        // Data chiusura
        if (!matchField(c.data_chiusura, dChi)) return false;
        // Date range (la scadenza considerata è quella effettiva, rinnovo se presente)
        var scadF = getContrattoScadenzaEffettiva(c);
        if (dDecoDa && dScadA) {
            // Entrambi inseriti: mostra tutti i contratti che si sorappongono al range
            if (c.data_decorrenza && c.data_decorrenza > dScadA) return false;
            if (scadF && scadF < dDecoDa) return false;
            if (!c.data_decorrenza && !scadF) return false;
        } else if (dDecoDa) {
            // Solo da decorrenza: contratti con decorrenza >= dDecoDa
            if (c.data_decorrenza && c.data_decorrenza < dDecoDa) return false;
            if (!c.data_decorrenza) return false;
        } else if (dScadA) {
            // Solo a scadenza: contratti con scadenza <= dScadA
            if (scadF && scadF > dScadA) return false;
            if (!scadF) return false;
        }
        return true;
    });

    closeFilterModal();
    renderContrattiList(f);
}

// ============================================
// MODALS
// ============================================

function openModal(type, id) {
    var overlay = document.getElementById('modalOverlay');
    var title = document.getElementById('modalTitle');
    var body = document.getElementById('modalBody');
    var modal = document.getElementById('modal');
    var html = '';

    if (type === 'newContratto' || type === 'editContratto') {
        var c = type === 'editContratto' ? appData.contratti.find(function(x) { return x.id === id; }) : null;
        title.textContent = c ? 'Modifica Contratto' : 'Nuovo Contratto';

        html = '<form id="contrattoForm" class="form-grid">';

        // --- SEZIONE CONTRATTO ---
        html += '<div class="form-section-title full"><i class="fas fa-file-contract"></i> Dati Contratto</div>';
        html += '<div class="form-group"><label>Identificativo <span class="req">*</span></label><input type="text" id="cf_identificativo" autocomplete="off" value="' + (c ? c.identificativo : '') + '" required></div>';
        html += '<div class="form-group"><label>Data Decorrenza <span class="req">*</span></label><input type="date" id="cf_decorrenza" autocomplete="off" value="' + (c ? c.data_decorrenza : '') + '" required></div>';
        html += '<div class="form-group"><label>Data Scadenza <span class="req">*</span></label><input type="date" id="cf_scadenza" autocomplete="off" value="' + (c ? c.data_scadenza : '') + '" required></div>';
        // Data Scadenza Rinnovo: inseribile solo in fase di modifica del contratto
        if (type === 'editContratto') {
            html += '<div class="form-group"><label>Data Scadenza Rinnovo</label><input type="date" id="cf_scadenza_rinnovo" autocomplete="off" title="Nuova data di scadenza dopo il rinnovo del contratto" value="' + (c ? (c.data_scadenza_rinnovo || '') : '') + '"></div>';
        }
        html += '<div class="form-group"><label>Data Chiusura</label><input type="date" id="cf_chiusura" autocomplete="off" value="' + (c && c.data_chiusura ? c.data_chiusura : '') + '"></div><br>';
        // --- SEZIONE CANONI ANNUALI ---
        html += '<div class="form-section-title full"><i class="fas fa-euro-sign"></i> Canoni Annuali</div>';
        html += '<div class="form-group full"><div id="canoniRowsContainer"></div>';
        html += '<button type="button" class="btn btn-sm btn-outline" onclick="addCanoneRow()"><i class="fas fa-plus"></i> Aggiungi Canone</button>';
        html += '<div id="canoniCoverageWarning" class="canoni-warning" style="display:none"></div></div>';
        html += '<div class="form-group full"><label>Note</label><textarea id="cf_note">' + (c ? (c.note || '') : '') + '</textarea></div>';

        // --- SEZIONE LOCATORI ---
        html += '<div class="form-section-title full"><i class="fas fa-user-tie"></i> Locatori</div>';
        html += '<div class="form-group full"><div id="locatoriRowsContainer"></div>';
        html += '<button type="button" class="btn btn-sm btn-outline" onclick="addLocatoreRow()"><i class="fas fa-plus"></i> Aggiungi Locatore</button></div>';

        // --- SEZIONE CONDUTTORI ---
        html += '<div class="form-section-title full"><i class="fas fa-user"></i> Conduttori</div>';
        html += '<div class="form-group full"><div id="conduttoriRowsContainer"></div>';
        html += '<button type="button" class="btn btn-sm btn-outline" onclick="addConduttoreRow()"><i class="fas fa-plus"></i> Aggiungi Conduttore</button></div>';

        // --- SEZIONE IMMOBILI ---
        html += '<div class="form-section-title full"><i class="fas fa-home"></i> Immobili</div>';
        html += '<div class="form-group full"><div id="immobiliRowsContainer"></div>';
        html += '<button type="button" class="btn btn-sm btn-outline" onclick="addImmobileRow()"><i class="fas fa-plus"></i> Aggiungi Immobile</button></div>';

        html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
        html += '</form>';





    } else if (type === 'newInquilino') {
        title.textContent = 'Nuovo Inquilino';
        html = '<form id="inquilinoForm" class="form-grid">';
        html += '<div class="form-group"><label>Nome</label><input type="text" id="iqf_nome" required></div>';
        html += '<div class="form-group"><label>Cognome</label><input type="text" id="iqf_cognome" required></div>';
        html += '<div class="form-group"><label>Codice Fiscale</label><input type="text" id="iqf_cf"></div>';
        html += '<div class="form-group"><label>Ragione Sociale</label><input type="text" id="iqf_rs"></div>';
        html += '<div class="form-actions full"><button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
        html += '</form>';



    } else if (type === 'viewContratto') {
        var cv = appData.contratti.find(function(x) { return x.id === id; });
        if (!cv) return;
        title.textContent = 'Dettaglio Contratto';
        var scadEffCv = getContrattoScadenzaEffettiva(cv);
        var dv = daysUntil(scadEffCv);
        var dl = dv > 0 ? dv + ' giorni alla scadenza' : dv === 0 ? 'Scade oggi!' : 'Scaduto da ' + Math.abs(dv) + ' giorni';
        var dc = dv <= 30 ? 'urgent' : '';
        // Mostra tutti i locatori/conduttori del contratto (la data di
        // chiusura del legame, se presente, viene indicata accanto al nome)
        var locRels = getLocatoriRelsByContratto(cv.id);
        var condRels = getConduttoriRelsByContratto(cv.id);
        html = '<div class="contract-details" style="margin-bottom:16px">';
        html += '<div class="contract-detail"><label>Identificativo</label><span>' + cv.identificativo + '</span></div>';
        // Mostra solo i canoni in corso alla data di sistema
        // (data_inizio <= oggi <= data_fine; date mancanti = estremi aperti)
        var oggiCanoni = new Date().toISOString().slice(0, 10);
        var canoniCv = getCanoniByContratto(cv.id).filter(function(ca) {
            return (!ca.data_inizio || ca.data_inizio <= oggiCanoni) && (!ca.data_fine || ca.data_fine >= oggiCanoni);
        });
        if (canoniCv.length > 0) {
            canoniCv.forEach(function(ca) {
                html += '<div class="contract-detail"><label>Canone ' + formatDate(ca.data_inizio) + ' → ' + formatDate(ca.data_fine) + '</label><span>' + formatCurrency(ca.importo) + '</span></div>';
                // "A carico di" ha senso solo se c'è l'imposta di registro
                if (parseFloat(ca.percentuale) > 0 || parseFloat(ca.valore_assoluto) > 0) {
                    html += '<div class="contract-detail"><label>A carico di</label><span>' + getCanoneACaricoDiLabel(ca.a_carico_di) + '</span></div>';
                }
            });
        } else {
            html += '<div class="contract-detail"><label>Canone Annuale</label><span>-</span></div>';
        }
        html += '<div class="contract-detail"><label>Decorrenza</label><span>' + formatDate(cv.data_decorrenza) + '</span></div>';
        var dcColor = dc ? 'color:var(--danger)' : '';
        html += '<div class="contract-detail"><label>Scadenza</label><span style="' + (!cv.data_scadenza_rinnovo ? dcColor : '') + '">' + formatDate(cv.data_scadenza) + '</span></div>';
        html += '<div class="contract-detail"><label>Scadenza Rinnovo</label><span style="' + (cv.data_scadenza_rinnovo ? dcColor : '') + '">' + (cv.data_scadenza_rinnovo ? formatDate(cv.data_scadenza_rinnovo) : '–') + '</span></div>';
        html += '<div class="contract-detail"><label>Chiusura</label><span>' + (cv.data_chiusura ? formatDate(cv.data_chiusura) : '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Rimanenza</label><span class="' + dc + '">' + dl + '</span></div>';
        html += '</div>';

        // Locatori
        html += '<div style="padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:12px">';
        html += '<strong><i class="fas fa-user-tie"></i> Locatori:</strong><br>';
        if (locRels.length > 0) {
            locRels.forEach(function(lr) {
                var loc = lr.persona;
                html += '<span style="display:inline-block;margin:4px 0">' + getPersonaLabelShort(loc) + (loc.codice_fiscale ? ' <small>(CF: ' + loc.codice_fiscale + ')</small>' : '') + ' <small style="color:var(--text-muted)">— Data Inizio: ' + formatDate(lr.data_decorrenza || cv.data_decorrenza) + (lr.data_chiusura ? ' · Data Chiusura: ' + formatDate(lr.data_chiusura) : '') + '</small></span><br>';
            });
        } else {
            html += 'N/A';
        }
        html += '</div>';

        // Conduttori
        html += '<div style="padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:12px">';
        html += '<strong><i class="fas fa-user"></i> Conduttori:</strong><br>';
        if (condRels.length > 0) {
            condRels.forEach(function(cr) {
                var cond = cr.persona;
                html += '<span style="display:inline-block;margin:4px 0">' + getPersonaLabelShort(cond) + (cond.codice_fiscale ? ' <small>(CF: ' + cond.codice_fiscale + ')</small>' : '') + ' <small style="color:var(--text-muted)">— Data Inizio: ' + formatDate(cr.data_decorrenza || cv.data_decorrenza) + (cr.data_chiusura ? ' · Data Chiusura: ' + formatDate(cr.data_chiusura) : '') + '</small></span><br>';
            });
        } else {
            html += 'N/A';
        }
        html += '</div>';

        // Immobili
        html += '<div style="padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:12px">';
        html += '<strong><i class="fas fa-home"></i> Immobili:</strong><br>';
        var immsCv = getImmobiliRelsByContratto(cv.id);
        if (immsCv.length > 0) {
            immsCv.forEach(function(im) {
                html += '<span style="display:inline-block;margin:4px 0">' + im.indirizzo + ', ' + im.citta + (im.foglio ? ' (Fg. ' + im.foglio + ', Part. ' + im.particella + ', Sub ' + im.sub + ')' : '') + (im.ape ? ' [APE]' : '') + '</span><br>';
            });
        } else {
            html += 'N/A';
        }
        html += '</div>';

        html += '<div style="padding:12px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px"><strong>Note:</strong> ' + (cv.note || 'Nessuna nota') + '</div>';

    } else if (type === 'deleteContrattoConfirm') {
        var cd = appData.contratti.find(function(x) { return x.id === id; });
        if (!cd) return;
        title.textContent = 'Conferma Eliminazione';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare il contratto <strong>' + cd.identificativo + '</strong> e tutti i dati collegati (locatori, conduttori, canoni, scadenze).</span>';
        html += '</div>';
        html += '<div class="form-group full"><label>Scrivi <strong>CONFERMA</strong> per procedere</label>';
        html += '<input type="text" id="deleteConfirmInput" placeholder="CONFERMA" data-case-skip="1" style="text-transform:uppercase">';
        html += '<div id="deleteConfirmWarning" style="display:none;color:var(--danger);font-size:0.82rem;margin-top:6px"><i class="fas fa-exclamation-circle"></i> Testo non corretto. Scrivi esattamente <strong>CONFERMA</strong></div>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" id="deleteConfirmBtn" disabled><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'newDelega') {
        title.textContent = 'Nuova Delega';
        html = delegaFormHtml(null);

    } else if (type === 'editDelega') {
        var de = appData.deleghe.find(function(x) { return x.id === id; });
        if (!de) return;
        title.textContent = 'Modifica Delega';
        html = delegaFormHtml(de);

    } else if (type === 'viewDelega') {
        var dv = appData.deleghe.find(function(x) { return x.id === id; });
        if (!dv) return;
        title.textContent = 'Dettagli Delega';
        var dvAzienda = !!(dv.ragione_sociale && !dv.nome && !dv.cognome);
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md)">';
        html += '<div class="contract-detail"><label>Tipo</label><span>' + (dvAzienda ? 'Azienda' : 'Persona Fisica') + '</span></div>';
        html += '<div class="contract-detail"><label>Cognome</label><span>' + (dv.cognome || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Nome</label><span>' + (dv.nome || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Ragione Sociale</label><span>' + (dv.ragione_sociale || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Codice Fiscale</label><span>' + (dv.codice_fiscale || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Data Scadenza Delega Unica</label><span>' + formatDate(dv.data_scadenza_delega_unica) + '</span></div>';
        html += '<div class="contract-detail"><label>Data Scadenza Cassetto Fiscale</label><span>' + formatDate(dv.data_scadenza_cassetto_fiscale) + '</span></div>';
        html += '<div class="contract-detail"><label>Data Scadenza Fatture e Corrispettivi</label><span>' + formatDate(dv.data_scadenza_fatture_corrispettivi) + '</span></div>';
        html += '</div>';

    } else if (type === 'deleteDelegaConfirm') {
        var dd = appData.deleghe.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Delega';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare la delega di <strong>' + (dd ? getDelegaLabel(dd) : 'N/A') + '</strong>.</span>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-delega" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'newMarchio') {
        title.textContent = 'Nuovo Marchio';
        html = marchioFormHtml(null);

    } else if (type === 'editMarchio') {
        var ma = appData.marchi.find(function(x) { return x.id === id; });
        if (!ma) return;
        title.textContent = 'Modifica Marchio';
        html = marchioFormHtml(ma);

    } else if (type === 'viewMarchio') {
        var mv = appData.marchi.find(function(x) { return x.id === id; });
        if (!mv) return;
        title.textContent = 'Dettagli Marchio';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md)">';
        html += '<div class="contract-detail"><label>Numero Identificativo</label><span>' + (mv.numero_identificativo || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Tipo</label><span>' + ((mv.ragione_sociale && !mv.nome && !mv.cognome) ? 'Azienda' : 'Persona Fisica') + '</span></div>';
        html += '<div class="contract-detail"><label>Cognome</label><span>' + (mv.cognome || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Nome</label><span>' + (mv.nome || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Ragione Sociale</label><span>' + (mv.ragione_sociale || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Codice Fiscale</label><span>' + (mv.codice_fiscale || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Data Scadenza</label><span>' + formatDate(mv.data_scadenza) + '</span></div>';
        html += '<div class="contract-detail"><label>Note</label><span>' + (mv.note || '-') + '</span></div>';
        html += '</div>';

    } else if (type === 'deleteMarchioConfirm') {
        var md = appData.marchi.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Marchio';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare il marchio <strong>' + (md ? getMarchioLabel(md) : 'N/A') + '</strong>.</span>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-marchio" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'newVerifica') {
        title.textContent = 'Nuova Verifica';
        html = verificaFormHtml(null);

    } else if (type === 'viewVerifica') {
        var vw = appData.verifiche.find(function(x) { return x.id === id; });
        if (!vw) return;
        title.textContent = 'Dettagli Verifica';
        var escVw = function(x) {
            return x ? String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
        };
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md)">';
        html += '<div class="contract-detail"><label>Tipo</label><span>' + (vw.tipo === 'azienda' ? 'Azienda' : 'Persona Fisica') + '</span></div>';
        html += '<div class="contract-detail"><label>Soggetto</label><span>' + escVw(getVerificaLabel(vw)) + '</span></div>';
        html += '<div class="contract-detail"><label>Codice Fiscale</label><span>' + escVw(vw.codice_fiscale) + '</span></div>';
        html += '<div class="contract-detail"><label>Ragione Sociale</label><span>' + escVw(vw.ragione_sociale || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Codice Fascicolo</label><span>' + escVw(vw.codice_fascicolo || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Data Prossima Verifica</label><span>' + formatDate(vw.data_prossima_verifica) + '</span></div>';
        html += '<div class="contract-detail"><label>Data Fine Monitoraggio</label><span>' + formatDate(vw.data_fine_monitoraggio) + '</span></div>';
        html += '<div class="contract-detail"><label>Data Cessazione</label><span>' + formatDate(vw.data_cessazione) + '</span></div>';
        html += '<div class="contract-detail"><label>Data Fine Mandato</label><span>' + formatDate(vw.data_fine_mandato) + '</span></div>';
        html += '<div class="contract-detail"><label>Note</label><span style="white-space:pre-wrap">' + (escVw(vw.note) || '-') + '</span></div>';
        html += '</div>';

    } else if (type === 'editVerifica') {
        var vv = appData.verifiche.find(function(x) { return x.id === id; });
        if (!vv) return;
        title.textContent = 'Modifica Verifica';
        html = verificaFormHtml(vv);

    } else if (type === 'deleteVerificaConfirm') {
        var vd = appData.verifiche.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Verifica';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare la verifica di <strong>' + (vd ? getVerificaLabel(vd) : 'N/A') + '</strong>';
        html += (vd && vd.codice_fascicolo ? ' (fascicolo ' + vd.codice_fascicolo + ')' : '') + '.</span>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-verifica" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'newPromemoria') {
        title.textContent = 'Nuovo Promemoria';
        html = promemoriaFormHtml(null);

    } else if (type === 'editPromemoria') {
        var pp = appData.promemoria.find(function(x) { return x.id === id; });
        if (!pp) return;
        title.textContent = 'Modifica Promemoria';
        html = promemoriaFormHtml(pp);

    } else if (type === 'deletePromemoriaConfirm') {
        var pd = appData.promemoria.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Promemoria';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare il promemoria <strong>' + (pd ? pd.descrizione : 'N/A') + '</strong>.</span>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-promemoria" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'viewPromemoria') {
        var pv = appData.promemoria.find(function(x) { return x.id === id; });
        if (!pv) return;
        title.textContent = 'Dettagli Promemoria';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md)">';
        html += '<div class="contract-detail"><label>Descrizione</label><span>' + (pv.descrizione || '-') + '</span></div>';
        html += '<div class="contract-detail"><label>Scadenza</label><span>' + formatDate(pv.data_scadenza) + '</span></div>';
        html += '<div class="contract-detail"><label>Fatto</label><span>' + (pv.fatto ? 'Sì' : 'No') + '</span></div>';
        html += '<div class="contract-detail"><label>Note</label><span>' + (pv.note || '-') + '</span></div>';
        html += '</div>';
        html += '<div class="form-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Chiudi</button></div>';

    } else if (type === 'listaPersone') {
        var personeList = ordinaPersonePerLista(dedupPersone(appData.persone));
        title.textContent = 'Anagrafiche Persone (' + personeList.length + ')';
        html = '<div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px">';
        html += '<button type="button" class="btn btn-outline btn-sm" data-action="export-persone-excel" title="Scarica in Excel l\'elenco delle anagrafiche persone"><i class="fas fa-file-excel"></i> Esporta Excel</button>';
        html += '<button type="button" class="btn btn-primary btn-sm" data-action="new-persona"><i class="fas fa-plus"></i> Nuova Anagrafica</button></div>';
        if (personeList.length === 0) {
            html += '<div class="empty-state"><i class="fas fa-users"></i><p>Nessuna anagrafica presente</p></div>';
        } else {
            html += '<div class="table-container" style="overflow-y:auto;max-height:55vh">';
            html += '<table class="list-table"><thead><tr><th>Cognome / Ragione Sociale</th><th>Nome</th><th>Codice Fiscale</th><th>Azioni</th></tr></thead><tbody>';
            personeList.forEach(function(p) {
                var isAzienda = p.ragione_sociale && !p.nome && !p.cognome;
                // Colonna "Cognome / Ragione Sociale": per le persone fisiche
                // compare solo il cognome, per le aziende la ragione sociale.
                var cognomeOSociale = isAzienda ? (p.ragione_sociale || '') : (p.cognome || '');
                html += '<tr><td><strong>' + (cognomeOSociale || '-') + '</strong></td>' +
                    '<td>' + (isAzienda ? '-' : (p.nome || '-')) + '</td>' +
                    '<td>' + (p.codice_fiscale || '-') + '</td>' +
                    '<td><div class="td-actions">' +
                    '<button type="button" data-action="edit-persona" data-id="' + p.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
                    '<button type="button" class="danger" data-action="delete-persona" data-id="' + p.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
                    '</div></td></tr>';
            });
            html += '</tbody></table></div>';
        }
        html += '';

    } else if (type === 'newPersona' || type === 'editPersona') {
        var pe = type === 'editPersona' ? appData.persone.find(function(x) { return x.id === id; }) : null;
        // Azienda = ragione sociale presente senza nome/cognome; altrimenti persona fisica.
        // In MODIFICA il tipo è fisso: una persona fisica resta tale, un'azienda resta tale.
        var torrePersona = pe ? (pe.ragione_sociale && !pe.nome && !pe.cognome) : false;
        title.textContent = pe ? 'Modifica Persona' : 'Nuova Persona';
        html = '<form id="personaForm" class="form-grid">';
        if (type === 'newPersona') {
            html += '<div class="form-section-title full"><i class="fas fa-user-tag"></i> Tipo Anagrafica</div>';
            html += '<div class="form-group full"><div class="radio-group" style="display:flex;gap:16px">';
            html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="pf_tipo" value="pf" onchange="togglePersonaType()"' + (!torrePersona ? ' checked' : '') + '> Persona Fisica</label>';
            html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="pf_tipo" value="azienda" onchange="togglePersonaType()"' + (torrePersona ? ' checked' : '') + '> Azienda</label>';
            html += '</div></div>';
        } else {
            // Campo nascosto: memorizza il tipo esistente (da non modificare)
            html += '<input type="hidden" id="pf_tipo" value="' + (torrePersona ? 'azienda' : 'pf') + '">';
            html += '<div class="form-section-title full"><i class="fas fa-user-tag"></i> Tipo: ' + (torrePersona ? 'Azienda' : 'Persona Fisica') + '</div>';
        }
        // Codice Fiscale, Cognome e Nome affiancati sulla stessa riga.
        // Con Azienda selezionata Cognome e Nome sono nascosti e restano
        // affiancati Codice Fiscale e Ragione Sociale.
        html += '<div class="persona-fields-row">';
        // Nella Nuova Anagrafica il Codice Fiscale è obbligatorio
        html += '<div class="form-group"><label>Codice Fiscale' + (type === 'newPersona' ? ' <span class="req">*</span>' : '') + '</label><input type="text" id="pf_cf" value="' + (pe ? (pe.codice_fiscale || '') : '') + '"' + (type === 'newPersona' ? ' required' : '') + '></div>';
        html += '<div class="form-group" id="pfGrpCognome"><label>Cognome</label><input type="text" id="pf_cognome" value="' + (pe ? (pe.cognome || '') : '') + '"></div>';
        html += '<div class="form-group" id="pfGrpNome"><label>Nome</label><input type="text" id="pf_nome" value="' + (pe ? (pe.nome || '') : '') + '"></div>';
        html += '<div class="form-group" id="pfGrpRs"><label>Ragione Sociale</label><input type="text" id="pf_rs" value="' + (pe ? (pe.ragione_sociale || '') : '') + '"></div>';
        html += '</div>';
        html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
        html += '</form>';
        modal._returnToList = 'listaPersone';

    } else if (type === 'listaImmobili') {
        var immobiliList = ordinaImmobiliPerLista(dedupImmobili(appData.immobili));
        title.textContent = 'Immobili (' + immobiliList.length + ')';
        html = '<div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px">';
        html += '<button type="button" class="btn btn-outline btn-sm" data-action="export-immobili-excel" title="Scarica in Excel l\'elenco degli immobili"><i class="fas fa-file-excel"></i> Esporta Excel</button>';
        html += '<button type="button" class="btn btn-primary btn-sm" data-action="new-immobile"><i class="fas fa-plus"></i> Nuovo Immobile</button></div>';
        if (immobiliList.length === 0) {
            html += '<div class="empty-state"><i class="fas fa-building"></i><p>Nessun immobile presente</p></div>';
        } else {
            html += '<div class="table-container" style="overflow-y:auto;max-height:55vh">';
            html += '<table class="list-table"><thead><tr><th>Indirizzo</th><th>Città</th><th>Foglio</th><th>Particella</th><th>Sub</th><th>Azioni</th></tr></thead><tbody>';
            immobiliList.forEach(function(i) {
                html += '<tr><td><strong>' + i.indirizzo + '</strong></td>' +
                    '<td>' + i.citta + '</td>' +
                    '<td>' + (i.foglio || '-') + '</td>' +
                    '<td>' + (i.particella || '-') + '</td>' +
                    '<td>' + (i.sub || '-') + '</td>' +
                    '<td><div class="td-actions">' +
                    '<button type="button" data-action="edit-immobile" data-id="' + i.id + '" title="Modifica"><i class="fas fa-pen"></i></button>' +
                    '<button type="button" class="danger" data-action="delete-immobile" data-id="' + i.id + '" title="Elimina"><i class="fas fa-trash"></i></button>' +
                    '</div></td></tr>';
            });
            html += '</tbody></table></div>';
        }
        html += '';

    } else if (type === 'newImmobile' || type === 'editImmobile') {
        var ie = type === 'editImmobile' ? appData.immobili.find(function(x) { return x.id === id; }) : null;
        title.textContent = ie ? 'Modifica Immobile' : 'Nuovo Immobile';
        html = '<form id="immobileForm" class="form-grid">';
        html += '<div class="form-group"><label>Indirizzo</label><input type="text" id="if_indirizzo" value="' + (ie ? (ie.indirizzo || '') : '') + '" required></div>';
        html += '<div class="form-group"><label>Città</label><input type="text" id="if_citta" value="' + (ie ? (ie.citta || '') : '') + '" required></div>';
        // Nel Nuovo Immobile i dati catastali sono obbligatori
        var immoStar = type === 'newImmobile' ? ' <span class="req">*</span>' : '';
        var immoReq = type === 'newImmobile' ? ' required' : '';
        html += '<div class="form-group"><label>Foglio' + immoStar + '</label><input type="text" id="if_foglio" value="' + (ie ? (ie.foglio || '') : '') + '"' + immoReq + '></div>';
        html += '<div class="form-group"><label>Particella' + immoStar + '</label><input type="text" id="if_particella" value="' + (ie ? (ie.particella || '') : '') + '"' + immoReq + '></div>';
        html += '<div class="form-group"><label>Sub' + immoStar + '</label><input type="text" id="if_sub" value="' + (ie ? (ie.sub || '') : '') + '"' + immoReq + '></div>';
        html += '<div class="form-group"><label>APE</label><div class="radio-group" style="display:flex;gap:16px;margin-top:6px">';
        html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="if_ape" value="true"' + (!(ie && ie.ape) ? ' checked' : '') + '> Sì</label>';
        html += '<label class="radio-label" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="if_ape" value="false"' + ((ie && ie.ape) ? ' checked' : '') + '> No</label></div></div>';
        html += '<div class="form-actions full"><button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Salva</button></div>';
        html += '</form>';
        modal._returnToList = 'listaImmobili';

    } else if (type === 'deletePersonaConfirm') {
        var pd = appData.persone.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Persona';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare la persona <strong>' + (pd ? getPersonaCognomeNomeLabel(pd) : 'N/A') + '</strong>.</span><br>';
        html += '<small>Verrà rimossa anche dai contratti in cui compare.</small>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-persona" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'deleteImmobileConfirm') {
        var idel = appData.immobili.find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Immobile';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare l\'immobile <strong>' + (idel ? idel.indirizzo + ', ' + idel.citta : 'N/A') + '</strong>.</span><br>';
        html += '<small>Verrà rimosso anche dai contratti in cui è associato.</small>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-immobile" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    } else if (type === 'ripristinaScadenzaConfirm') {
        var rs = appData.scadenze.find(function(x) { return x.id === id; });
        if (!rs) return;
        var rsC = getContrattoById(rs.contratto_id);
        title.textContent = 'Ripristina Scadenza';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--primary)">';
        html += '<strong><i class="fas fa-undo"></i> Conferma ripristino</strong><br>';
        html += '<span>La scadenza <strong>' + (rs.prossima_scadenza ? formatDate(rs.prossima_scadenza) : '-') + '</strong>' +
            (rsC ? ' del contratto <strong>' + rsC.identificativo + '</strong>' : '') +
            ' (' + formatCurrency(rs.importo) + ') tornerà tra le scadenze <strong>da pagare</strong>.</span><br>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-primary" data-action="confirm-restore-scadenza" data-id="' + id + '"><i class="fas fa-undo"></i> Ripristina</button>';
        html += '</div>';

    } else if (type === 'completaScadenza') {
        var sc = appData.scadenze.find(function(x) { return x.id === id; });
        if (!sc) return;
        var scC = getContrattoById(sc.contratto_id);
        title.textContent = 'Completa Scadenza';
        html = '<form id="completaScadenzaForm" class="form-grid">';
        html += '<div style="grid-column:1/-1;padding:14px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:4px">';
        html += '<div class="contract-detail"><label>Contratto</label><span><strong>' + (scC ? scC.identificativo : 'Contratto #' + sc.contratto_id) + '</strong></span></div>';
        html += '</div>';
        html += '<div class="form-group full"><label>Data di completamento</label><input type="date" id="scadDataCompletamento" value="' + toLocalDateStr(new Date()) + '" required></div>';
        html += '<div class="form-actions full"><button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button><button type="submit" class="btn btn-success"><i class="fas fa-check"></i> Conferma Completamento</button></div>';
        html += '</form>';

    } else if (type === 'newServizioFirma') {
        title.textContent = 'Nuovo Inserimento';
        html = servizioFirmaFormHtml();

    } else if (type === 'editServizioFirma') {
        var sfe = (appData.servizi_firma || []).find(function(x) { return x.id === id; });
        if (!sfe) return;
        title.textContent = 'Modifica Inserimento';
        html = servizioFirmaFormHtml(sfe);

    } else if (type === 'viewServizioFirma') {
        var sfv = (appData.servizi_firma || []).find(function(x) { return x.id === id; });
        if (!sfv) return;
        title.textContent = 'Dettagli Servizio';
        var siNo = function(v) { return v ? 'Sì' : 'No'; };
        // Come il dettaglio dei contratti: una barra per ogni parte della
        // finestra Inserimento e sotto i campi di quella parte.
        var riga = function(etichetta, valore) {
            return '<div class="contract-detail"><label>' + etichetta + '</label><span>' + valore + '</span></div>';
        };
        var sezione = function(icona, titolo, righe) {
            return '<div class="form-section-title" style="margin:0 0 8px"><i class="fas ' + icona + '"></i> ' + titolo + '</div>' +
                '<div class="contract-details">' + righe.join('') + '</div>';
        };
        html = '';
        html += sezione('fa-circle-plus', 'Inserimento', [
            riga('Cognome', sfv.cognome || '-'),
            riga('Nome', sfv.nome || '-'),
            riga('Codice Fiscale', sfv.codice_fiscale || '-')
        ]);
        html += sezione('fa-signature', 'Firma Digitale', [
            riga('Data Scadenza', sfv.firma_data_scadenza ? formatDate(sfv.firma_data_scadenza) : '-'),
            riga('Data Restituzione', sfv.firma_data_restituzione ? formatDate(sfv.firma_data_restituzione) : '-'),
            riga('Remota', siNo(sfv.firma_remota)),
            riga('Note', sfv.firma_note || '-')
        ]);
        html += sezione('fa-landmark', 'ADE', [
            riga('Password Iniziale', sfv.ade_password_iniziale || '-'),
            riga('Codice Fiscale', sfv.ade_codice_fiscale || '-'),
            riga('Password', sfv.ade_password || '-'),
            riga('PIN', sfv.ade_pin || '-'),
            riga('Dismesso', siNo(sfv.ade_dismesso)),
            riga('Ragione Sociale', adeTestoRighe(sfv.ade_ragione_sociale, '<br>')),
            riga('PIN Ragione Sociale', adeTestoRighe(sfv.ade_pin_ragione_sociale, '<br>')),
            riga('Note', sfv.ade_note || '-')
        ]);
        html += sezione('fa-id-badge', 'SPID', [
            riga('Gestore', sfv.spid_gestore || '-'),
            riga('Nome Utente', sfv.spid_nome_utente || '-'),
            riga('Password', sfv.spid_password || '-'),
            riga('PIN Applicazione', sfv.spid_pin_applicazione || '-')
        ]);
        html += sezione('fa-id-card', 'CIE', [
            riga('Password', sfv.cie_password || '-'),
            riga('PIN', sfv.cie_pin || '-')
        ]);
        html += sezione('fa-notes-medical', 'Tessera Sanitaria', [
            riga('PIN', sfv.ts_pin || '-')
        ]);

    } else if (type === 'deleteServizioFirmaConfirm') {
        var sfd = (appData.servizi_firma || []).find(function(x) { return x.id === id; });
        title.textContent = 'Elimina Servizio';
        html = '<div style="padding:16px;background:var(--bg);border-radius:var(--radius-md);margin-bottom:16px;border-left:4px solid var(--danger)">';
        html += '<strong style="color:var(--danger)"><i class="fas fa-exclamation-triangle"></i> Attenzione!</strong><br>';
        html += '<span>Stai per eliminare il servizio di <strong>' + (sfd ? getServizioFirmaLabel(sfd) : 'N/A') + '</strong>.</span>';
        html += '</div>';
        html += '<div class="form-actions full">';
        html += '<button type="button" class="btn btn-outline" data-action="close-modal">Annulla</button>';
        html += '<button type="button" class="btn btn-danger" data-action="confirm-delete-servizio-firma" data-id="' + id + '"><i class="fas fa-trash"></i> Elimina</button>';
        html += '</div>';

    }

    body.innerHTML = html;
    overlay.classList.add('show');
    var chiudiX = document.querySelector('#modalOverlay .modal-close');
    if (chiudiX) chiudiX.style.display = '';
    // La finestrella si apre sempre dall'inizio: azzera lo scroll interno
    // (modal-body), così non riparte dal punto in cui si era arrivati
    // nell'ultima apertura del form.
    modal.scrollTop = 0;
    body.scrollTop = 0;

    // Pulsante maiuscolo/minuscolo: accanto al titolo del modale, compare
    // solo se la finestra ha campi di testo (contratto, promemoria, deleghe,
    // marchi, persone, immobili...) e applica subito la modalità scelta.
    setupContrattoCaseFields(body);
    var caseBtn = document.getElementById('caseToggleBtn');
    var hasCaseFields = !!body.querySelector('.case-field');
    if (caseBtn) caseBtn.hidden = !hasCaseFields;
    if (hasCaseFields) {
        updateCaseToggleBtn();
        applyContrattoCase();
    }

    // Attach form listeners
    var cf = document.getElementById('contrattoForm');
    if (cf) {
        cf.addEventListener('submit', function(e) { e.preventDefault(); saveContratto(id); });
        // I contatori delle righe ripartono sempre da 1 a ogni apertura del form
        canoneRowCounter = 0;
        locatoreRowCounter = 0;
        conduttoreRowCounter = 0;
        immobileRowCounter = 0;
        // Populate existing canoni annuali for edit mode
        if (type === 'editContratto' && id) {
            var existingCanoni = getCanoniByContratto(id);
            existingCanoni.forEach(function(ca) {
                addCanoneRow(ca.importo, ca.data_inizio, ca.data_fine, ca.note || '', ca.tassazione_cedolare_secca, ca.percentuale, ca.valore_assoluto, ca.a_carico_di);
            });
            // Populate existing locatori (con le date salvate nel legame)
            var existingLocRels = appData.contratto_locatori.filter(function(r) { return r.contratto_id === id; });
            getLocatoriByContratto(id).forEach(function(p) {
                var rel = existingLocRels.find(function(r) { return r.persona_id === p.id; }) || null;
                addLocatoreRow(p, true, rel);
            });
            // Populate existing conduttori (con le date salvate nel legame)
            var existingCondRels = appData.contratto_conduttori.filter(function(r) { return r.contratto_id === id; });
            getConduttoriByContratto(id).forEach(function(p) {
                var rel = existingCondRels.find(function(r) { return r.persona_id === p.id; }) || null;
                addConduttoreRow(p, true, rel);
            });
            // Populate existing immobili del contratto
            getImmobiliRelsByContratto(id).forEach(function(m) { addImmobileRow(m); });
        }
        // If new contract, add one empty row for each section
        if (type === 'newContratto') {
            addCanoneRow();
            addLocatoreRow();
            addConduttoreRow();
            addImmobileRow();
        }
        // Le date di locatori/conduttori seguono quelle del contratto in tempo reale
        var decoInput = document.getElementById('cf_decorrenza');
        var chiusInput = document.getElementById('cf_chiusura');
        if (decoInput) decoInput.addEventListener('input', syncPersonaDateFields);
        if (chiusInput) chiusInput.addEventListener('input', syncPersonaDateFields);
        syncPersonaDateFields();
        // Applica la modalità salvata (maiuscolo/minuscolo) anche ai valori
        // già presenti nel form, così la preferenza vale a ogni apertura
        applyContrattoCase();
        // Avviso quando i canoni non coprono l'intero periodo del contratto
        // (fino alla scadenza o, se presente, alla scadenza rinnovo)
        var scadInput = document.getElementById('cf_scadenza');
        var scadRinnovoInput = document.getElementById('cf_scadenza_rinnovo');
        if (decoInput) decoInput.addEventListener('input', updateCanoniCoverageWarning);
        if (scadInput) scadInput.addEventListener('input', updateCanoniCoverageWarning);
        if (scadRinnovoInput) scadRinnovoInput.addEventListener('input', updateCanoniCoverageWarning);
        updateCanoniCoverageWarning();
    }
    var iqf = document.getElementById('inquilinoForm');
    if (iqf) iqf.addEventListener('submit', function(e) { e.preventDefault(); saveInquilino(); });

    var perf = document.getElementById('personaForm');
    if (perf) {
        perf.addEventListener('submit', function(e) { e.preventDefault(); savePersona(id); });
        togglePersonaType();
    }

    var immf = document.getElementById('immobileForm');
    if (immf) immf.addEventListener('submit', function(e) { e.preventDefault(); saveImmobile(id); });

    var csf = document.getElementById('completaScadenzaForm');
    if (csf) csf.addEventListener('submit', function(e) { e.preventDefault(); salvaCompletamentoScadenza(id); });

    var dlf = document.getElementById('delegaForm');
    if (dlf) {
        dlf.addEventListener('submit', function(e) { e.preventDefault(); saveDelega(); });
        // Suggerimenti dai dati gia' presenti, stessa logica della finestra
        // Nuovo Contratto: Nome/Cognome/Ragione Sociale propongono i valori
        // dell'anagrafica; il Codice Fiscale propone solo i CF del tipo
        // scelto (persona fisica o azienda) e, alla scelta, compila gli
        // altri campi della delega.
        setupPersonFieldAutocomplete(document.getElementById('dl_cognome'), 'cognome');
        setupPersonFieldAutocomplete(document.getElementById('dl_nome'), 'nome');
        setupPersonFieldAutocomplete(document.getElementById('dl_rs'), 'ragione_sociale');
        // Avviso "scheda già esistente" mentre si compilano i campi.
        collegaAvvisoDuplicato(dlf, 'deleghe', 'dlAvvisoDuplicato', function() {
            var isAz = getDelegaType() === 'azienda';
            var campo = function(cid) { var e = document.getElementById(cid); return e ? e.value.trim() : ''; };
            return {
                codice_fiscale: campo('dl_cf'),
                cognome: isAz ? '' : campo('dl_cognome'),
                nome: isAz ? '' : campo('dl_nome'),
                ragione_sociale: isAz ? campo('dl_rs') : ''
            };
        }, function() { return (document.getElementById('dl_id') || {}).value; });
        var dlCf = document.getElementById('dl_cf');
        if (dlCf) setupCfAutocomplete(dlCf, dlf, {
            // Suggerimenti solo del tipo scelto nella finestra
            getTipo: function() { return getDelegaType(); },
            onPick: function(p) {
                // Il soggetto scelto imposta anche il tipo, come nel contratto
                var isAz = !!(p.ragione_sociale && !p.nome);
                var radio = dlf.querySelector('input[name="dl_tipo"][value="' + (isAz ? 'azienda' : 'pf') + '"]');
                if (radio) radio.checked = true;
                var c = document.getElementById('dl_cognome');
                var n = document.getElementById('dl_nome');
                var r = document.getElementById('dl_rs');
                if (c) c.value = p.cognome || '';
                if (n) n.value = p.nome || '';
                if (r) r.value = p.ragione_sociale || '';
                toggleDelegaType(isAz ? 'azienda' : 'pf');
            }
        });
        // Stato iniziale dei campi in base al tipo selezionato (default PF)
        toggleDelegaType(getDelegaType());
    }


    var vf = document.getElementById('verificaForm');
    if (vf) {
        vf.addEventListener('submit', function(e) { e.preventDefault(); saveVerifica(); });
        // Suggerimenti dai dati gia' presenti, stessa logica delle finestre
        // Delega e Marchio: Cognome/Nome/Ragione Sociale propongono i valori
        // dell'anagrafica, il Codice Fiscale propone solo i soggetti del tipo
        // scelto (persona fisica o azienda) e alla scelta compila gli altri
        // campi, impostando il tipo.
        setupPersonFieldAutocomplete(document.getElementById('vf_cognome'), 'cognome');
        setupPersonFieldAutocomplete(document.getElementById('vf_nome'), 'nome');
        setupPersonFieldAutocomplete(document.getElementById('vf_rs'), 'ragione_sociale');
        // Avviso "scheda già esistente" mentre si compilano i campi.
        collegaAvvisoDuplicato(vf, 'verifiche', 'vfAvvisoDuplicato', function() {
            var isAz = getVerificaTipo() === 'azienda';
            var campo = function(cid) { var e = document.getElementById(cid); return e ? e.value.trim() : ''; };
            return {
                codice_fiscale: campo('vf_cf'),
                cognome: isAz ? '' : campo('vf_cognome'),
                nome: isAz ? '' : campo('vf_nome'),
                ragione_sociale: isAz ? campo('vf_rs') : ''
            };
        }, function() { return (document.getElementById('vf_id') || {}).value; });
        var vfCf = document.getElementById('vf_cf');
        if (vfCf) setupCfAutocomplete(vfCf, vf, {
            // Suggerimenti solo del tipo scelto nella finestra
            getTipo: function() { return getVerificaTipo(); },
            onPick: function(p) {
                var isAz = !!(p.ragione_sociale && !p.nome);
                var radio = vf.querySelector('input[name="vf_tipo"][value="' + (isAz ? 'azienda' : 'pf') + '"]');
                if (radio) radio.checked = true;
                var c = document.getElementById('vf_cognome');
                var n = document.getElementById('vf_nome');
                var r = document.getElementById('vf_rs');
                if (c) c.value = p.cognome || '';
                if (n) n.value = p.nome || '';
                if (r) r.value = p.ragione_sociale || '';
                toggleVerificaType(isAz ? 'azienda' : 'pf');
            }
        });
        // Stato iniziale dei campi in base al tipo selezionato (default PF)
        toggleVerificaType(getVerificaTipo());
    }

    var mkf = document.getElementById('marchioForm');
    if (mkf) {
        mkf.addEventListener('submit', function(e) { e.preventDefault(); saveMarchio(); });
        // Suggerimenti dai dati gia' presenti, stessa logica del contratto:
        // Cognome/Nome/Ragione Sociale propongono i valori dell'anagrafica;
        // il Codice Fiscale propone solo soggetti del tipo scelto (persona
        // fisica o azienda) e, alla scelta, compila anche gli altri campi.
        setupPersonFieldAutocomplete(document.getElementById('mk_cognome'), 'cognome');
        setupPersonFieldAutocomplete(document.getElementById('mk_nome'), 'nome');
        setupPersonFieldAutocomplete(document.getElementById('mk_rs'), 'ragione_sociale');
        var mkCf = document.getElementById('mk_cf');
        if (mkCf) setupCfAutocomplete(mkCf, mkf, {
            // Suggerimenti solo del tipo scelto nella finestra
            getTipo: function() { return getMarchioTipo(); },
            onPick: function(p) {
                var isAz = !!(p.ragione_sociale && !p.nome);
                var radio = mkf.querySelector('input[name="mk_tipo"][value="' + (isAz ? 'azienda' : 'pf') + '"]');
                if (radio) radio.checked = true;
                var c = document.getElementById('mk_cognome');
                var n = document.getElementById('mk_nome');
                var r = document.getElementById('mk_rs');
                if (c) c.value = p.cognome || '';
                if (n) n.value = p.nome || '';
                if (r) r.value = p.ragione_sociale || '';
                toggleMarchioType(isAz ? 'azienda' : 'pf');
            }
        });
        // Stato iniziale dei campi in base al tipo selezionato (default PF)
        toggleMarchioType(getMarchioTipo());
    }

    var prf = document.getElementById('promemoriaForm');
    if (prf) {
        prf.addEventListener('submit', function(e) { e.preventDefault(); savePromemoria(); });
        // Promemoria già "Fatto": se si cambia la data di scadenza, la casella
        // Fatto si toglie in automatico mentre si compila la finestra.
        var prScadenza = document.getElementById('pr_scadenza');
        var prFatto = document.getElementById('pr_fatto');
        var controllaCambioScadenza = function() {
            if (!prScadenza || !prFatto) return;
            var originale = String(prScadenza.getAttribute('data-scadenza-originale') || '');
            if (String(prScadenza.value || '') !== originale && prFatto.checked) {
                prFatto.checked = false;
            }
        };
        if (prScadenza) {
            prScadenza.addEventListener('input', controllaCambioScadenza);
            prScadenza.addEventListener('change', controllaCambioScadenza);
        }
    }

    var sff = document.getElementById('servizioFirmaForm');
    if (sff) {
        sff.addEventListener('submit', function(e) { e.preventDefault(); saveServizioFirma(); });
        // Suggerimenti dai dati gia' presenti, stessa logica delle altre
        // finestre: Cognome e Nome propongono i valori dell'anagrafica e il
        // Codice Fiscale propone le persone fisiche, compilando gli altri due
        // campi alla scelta.
        setupPersonFieldAutocomplete(document.getElementById('sf_cognome'), 'cognome');
        setupPersonFieldAutocomplete(document.getElementById('sf_nome'), 'nome');

        // Avviso "scheda già esistente" mentre si compilano i campi.
        collegaAvvisoDuplicato(sff, 'servizi_firma', 'sfAvvisoDuplicato', function() {
            var campo = function(cid) { var e = document.getElementById(cid); return e ? e.value.trim() : ''; };
            return {
                codice_fiscale: campo('sf_cf'),
                cognome: campo('sf_cognome'),
                nome: campo('sf_nome')
            };
        }, function() { return (document.getElementById('sf_id') || {}).value; });

        // Campi della sezione ADE (il Codice Fiscale dell'ADE escluso).
        var sfCf = document.getElementById('sf_cf');
        var sfAdeCf = document.getElementById('sf_ade_cf');
        var ultimoCfCopiato = '';
        var campiAdeCompilabili = function() {
            return [
                document.getElementById('sf_ade_password_iniziale'),
                document.getElementById('sf_ade_password'),
                document.getElementById('sf_ade_pin'),
                document.getElementById('sf_ade_dismesso'),
                document.getElementById('sf_ade_note')
            ].concat(Array.prototype.slice.call(document.querySelectorAll('#sf_ade_rs_list .sf-ade-rs, #sf_ade_rs_list .sf-ade-pin-rs')));
        };
        var sezioneAdeCompilata = function() {
            return campiAdeCompilabili().some(function(el) {
                if (!el) return false;
                if (el.type === 'checkbox') return !!el.checked;
                return String(el.value || '').trim() !== '';
            });
        };
        // Il codice fiscale dell'Inserimento viene copiato nel campo Codice
        // Fiscale della sezione ADE solo quando almeno un campo dell'ADE è
        // compilato. Un codice diverso scritto a mano nell'ADE resta com'è.
        var sincronizzaCfAde = function() {
            if (!sfCf || !sfAdeCf) return;
            var v = String(sfCf.value || '').trim();
            var attuale = String(sfAdeCf.value || '').trim();
            if (!sezioneAdeCompilata()) {
                if (ultimoCfCopiato !== '' && attuale === ultimoCfCopiato) sfAdeCf.value = '';
                if (attuale === '' || attuale === ultimoCfCopiato) ultimoCfCopiato = '';
                return;
            }
            if (attuale === '' || attuale === ultimoCfCopiato) {
                sfAdeCf.value = v;
                ultimoCfCopiato = v;
            } else {
                ultimoCfCopiato = '';
            }
        };
        // Eventi che arrivano dagli input del form: copre anche le righe
        // Ragione Sociale aggiunte dopo l'apertura della finestra.
        sff.addEventListener('input', sincronizzaCfAde);
        sff.addEventListener('change', sincronizzaCfAde);
        // Copre anche i valori scritti dai suggerimenti (scelta con il mouse)
        // e le righe Ragione Sociale aggiunte o rimosse.
        sff.addEventListener('click', function() { setTimeout(sincronizzaCfAde, 0); });

        if (sfCf) setupCfAutocomplete(sfCf, sff, {
            tipo: 'pf',
            onPick: function(p) {
                var c = document.getElementById('sf_cognome');
                var n = document.getElementById('sf_nome');
                if (c) c.value = p.cognome || '';
                if (n) n.value = p.nome || '';
                sincronizzaCfAde();
            }
        });
    }

    // Delete confirmation modal
    var deleteInput = document.getElementById('deleteConfirmInput');
    var deleteBtn = document.getElementById('deleteConfirmBtn');
    var deleteWarning = document.getElementById('deleteConfirmWarning');
    if (deleteInput && deleteBtn) {
        deleteInput.addEventListener('input', function() {
            var isCorrect = deleteInput.value.trim().toUpperCase() === 'CONFERMA';
            deleteBtn.disabled = !isCorrect;
            if (deleteWarning) deleteWarning.style.display = (deleteInput.value.length > 0 && !isCorrect) ? 'block' : 'none';
        });
        deleteBtn.addEventListener('click', function() {
            if (deleteInput.value.trim().toUpperCase() === 'CONFERMA') {
                closeModal();
                deleteContratto(id);
            }
        });
    }
}

function closeModal() {
    document.getElementById('modalOverlay').classList.remove('show');
    // Se la pagina Generale è aperta, riallinea la lista anagrafiche dopo una
    // nuova anagrafica / modifica / eliminazione fatta dalla modale.
    var paginaGenerale = document.getElementById('page-generale');
    if (paginaGenerale && paginaGenerale.classList.contains('active')) renderGenerale();
}

// ============================================
// CRUD OPERATIONS (MySQL API)
// ============================================

// --- Save/Update Persona ---
async function upsertPersona(dati) {
    // Check if persona with same CF exists
    if (dati.codice_fiscale) {
        var existing = appData.persone.find(function(p) { return p.codice_fiscale === dati.codice_fiscale; });
        if (existing) return existing.id;
    }
    var { data, error } = await db.from('anagrafica_persona').insert({
        nome: dati.nome,
        cognome: dati.cognome,
        codice_fiscale: dati.codice_fiscale || null,
        ragione_sociale: dati.ragione_sociale || null
    }).select('id').single();
    if (error) { console.error('Errore save persona:', error); return null; }
    appData.persone.push({ id: data.id, ...dati });
    return data.id;
}

// --- Save/Update Immobile ---
async function upsertImmobile(dati) {
    var { data, error } = await db.from('immobili').insert({
        indirizzo: dati.indirizzo,
        citta: dati.citta,
        foglio: dati.foglio || null,
        particella: dati.particella || null,
        sub: dati.sub || null,
        ape: dati.ape || false
    }).select('id').single();
    if (error) { console.error('Errore save immobile:', error); return null; }
    appData.immobili.push({ id: data.id, ...dati });
    return data.id;
}

// --- Immobile esistente: proposta di modifica invece di un duplicato ---
// Al salvataggio del contratto, se i dati catastali inseriti (Foglio /
// Particella / Sub) coincidono in ALMENO UN valore con un immobile già
// presente, si propone di MODIFICARE quell'immobile invece di crearne uno
// nuovo. Serve a coprire il caso: immobile scelto dai suggerimenti e poi
// modificato (indirizzo/citta) oppure dati catastali inseriti a mano.
function descrizioneImmobile(i) {
    var cad = [i.foglio ? ('Fg. ' + i.foglio) : '', i.particella ? ('Part. ' + i.particella) : '',
               i.sub ? ('Sub ' + i.sub) : ''].filter(Boolean).join(', ');
    return (i.indirizzo || '') + (i.citta ? (i.indirizzo ? ', ' : '') + i.citta : '') +
           (cad ? ' (' + cad + ')' : '');
}

// Versione con escape HTML della descrizione, per l'uso nelle card HTML della modale.
function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function descrHtml(i) {
    return escapeHtml(descrizioneImmobile(i));
}

// Immobili già presenti con almeno un dato catastale uguale a quello inserito,
// ordinati per somiglianza (piu' dati catastali coincidenti, poi indirizzo/citta).
// Gli immobili con descrizione identica (stesso indirizzo, città e dati
// catastali) vengono deduplicati: nella lista ne appare uno solo, il più
// recente, invece di più righe uguali.
function trovaImmobiliConCatastaliSimili(dati) {
    var candidati = [];
    appData.immobili.forEach(function(i) {
        var coincidenze = 0;
        CATASTALI_KEYS.forEach(function(k) {
            if (dati[k] && i[k] && sameCatastale(dati[k], i[k])) coincidenze++;
        });
        if (coincidenze > 0) {
            var extra = (sameCatastale(dati.indirizzo, i.indirizzo) ? 1 : 0) +
                        (sameCatastale(dati.citta, i.citta) ? 1 : 0);
            candidati.push({ imm: i, coincidenze: coincidenze, extra: extra });
        }
    });
    // Deduplica sugli immobili con dati identici (indirizzo, citta' e dati
    // catastali confrontati senza distinzione maiuscole/minuscole, come fa
    // il resto della ricerca): si tiene solo quello con id più alto,
    // l'ultimo inserito.
    var perDati = {};
    candidati.forEach(function(c) {
        var i = c.imm;
        var key = CATASTALI_KEYS.concat(['indirizzo', 'citta']).map(function(k) {
            return String(i[k] == null ? '' : i[k]).trim().toLowerCase().replace(/\s+/g, ' ');
        }).join('|');
        var prev = perDati[key];
        if (!prev || i.id > prev.imm.id) perDati[key] = c;
    });
    var out = Object.keys(perDati).map(function(k) { return perDati[k]; });
    out.sort(function(a, b) {
        if (b.coincidenze !== a.coincidenze) return b.coincidenze - a.coincidenze;
        if (b.extra !== a.extra) return b.extra - a.extra;
        return a.imm.id - b.imm.id;
    });
    return out;
}

// ---- Dialog in stile app per la scelta dell'immobile (al posto di
// window.confirm/window.prompt, poco leggibili con più risultati) ----
// Apre la modale di conferma (confirmOverlay) con testo, elenco di card e
// pulsanti personalizzati. Restituisce una Promise:
//  - resolve(valore) se l'utente clicca uno dei pulsanti
//  - resolve(null) se chiude la modale (X / tasto Esc / click fuori)
function apriDialogImmobile(opzioni) {
    return new Promise(function(resolve) {
        var overlay = document.getElementById('confirmOverlay');
        if (!overlay) { resolve(null); return; }
        var txt = document.getElementById('confirmText');
        var lst = document.getElementById('confirmList');
        var act = document.getElementById('confirmActions');
        var ico = document.getElementById('confirmIcon');
        var ttl = document.getElementById('confirmTitle');
        var ref = document.getElementById('confirmRef');
        var btnX = document.getElementById('confirmClose');
        ttl.textContent = opzioni.titolo || 'Conferma';
        // Riga a cui si riferisce la finestrella (es. "Immobile 2 di 3")
        if (ref) { ref.textContent = opzioni.riferimento || ''; ref.hidden = !opzioni.riferimento; }
        txt.textContent = opzioni.testo || '';
        txt.hidden = !opzioni.testo;
        ico.innerHTML = opzioni.icona || '<i class="fas fa-home"></i>';
        lst.innerHTML = '';
        (opzioni.elementi || []).forEach(function(e) {
            var div = document.createElement('div');
            div.className = 'confirm-item';
            div.innerHTML = e.html;
            if (e.onClick) { div.style.cursor = 'pointer'; div.onclick = function() { chiudi(); resolve(e.value); }; }
            // Azioni proprie della singola card (es. "Usa così com'è"): su un
            // rigo in fondo alla card, senza attivare il click sulla riga.
            if ((e.azioni || []).length > 0) {
                var azioni = document.createElement('div');
                azioni.className = 'ci-azioni';
                e.azioni.forEach(function(a) {
                    var ba = document.createElement('button');
                    ba.type = 'button';
                    ba.className = 'btn btn-sm ' + (a.classe || 'btn-outline');
                    ba.textContent = a.etichetta;
                    ba.onclick = function(ev) {
                        if (ev) ev.stopPropagation();
                        chiudi();
                        resolve(a.value);
                    };
                    azioni.appendChild(ba);
                });
                div.appendChild(azioni);
            }
            lst.appendChild(div);
        });
        lst.hidden = (opzioni.elementi || []).length === 0;
        act.innerHTML = '';
        (opzioni.pulsanti || []).forEach(function(p) {
            var b = document.createElement('button');
            b.className = 'btn ' + (p.classe || 'btn-outline');
            b.textContent = p.etichetta;
            b.onclick = function() { chiudi(); resolve(p.value); };
            act.appendChild(b);
        });
        function chiudi() {
            overlay.classList.remove('show');
            document.removeEventListener('keydown', suEsc);
        }
        function suEsc(ev) { if (ev.key === 'Escape') { chiudi(); resolve(null); } }
        overlay.onclick = function(ev) { if (ev.target === overlay) { chiudi(); resolve(null); } };
        // La X chiude la finestrella senza scegliere nulla: l'utente torna al
        // form per ricontrollare i dati inseriti (come Esc o click fuori).
        if (btnX) btnX.onclick = function() { chiudi(); resolve(null); };
        document.addEventListener('keydown', suEsc);
        overlay.classList.add('show');
    });
}

async function aggiornaImmobileEsistente(id, dati) {
    var d = {
        indirizzo: dati.indirizzo,
        citta: dati.citta,
        foglio: dati.foglio || null,
        particella: dati.particella || null,
        sub: dati.sub || null,
        ape: !!dati.ape
    };
    var { error } = await db.from('immobili').update(d).eq('id', id);
    if (error) { console.error('Errore update immobile:', error); return false; }
    var idx = appData.immobili.findIndex(function(x) { return x.id === id; });
    if (idx >= 0) Object.assign(appData.immobili[idx], d);
    return true;
}

// Valore restituito da risolviImmobileDaRiga quando l'utente chiude la
// finestrella (X / Esc / click fuori) senza scegliere: il salvataggio va
// annullato, così può tornare al form e ricontrollare i dati inseriti.
var IMMOBILE_ANNULLATO = '__annullato__';

// Restituisce l'id dell'immobile da collegare al contratto: se esiste un
// immobile con dati catastali coincidenti propone di USARLO così com'è oppure
// di modificarlo con i dati della riga; se nessuno corrisponde (o l'utente
// sceglie "Crea un nuovo immobile") ne crea uno nuovo. Chiudendo la finestrella
// senza scegliere restituisce IMMOBILE_ANNULLATO.
// "riferimento" (opzionale) è il testo che identifica la riga del contratto
// (es. "Immobile 2 di 3"), mostrato nella finestrella.
async function risolviImmobileDaRiga(dati, riferimento) {
    var simili = trovaImmobiliConCatastaliSimili(dati);
    if (simili.length === 0) return await upsertImmobile(dati);

    var piuSimile = simili[0].imm;
    var datiRiga = descrizioneImmobile(dati);

    if (simili.length === 1) {
        var scelta = await apriDialogImmobile({
            titolo: 'Immobile già presente',
            icona: '<i class="fas fa-clone"></i>',
            riferimento: riferimento,
            testo: 'Esiste già un immobile con dati catastali coincidenti. Puoi usarlo così com\'è, modificarlo con i dati della riga oppure crearne uno nuovo.',
            elementi: [
                { html: '<div class="ci-label">Immobile esistente</div><div class="ci-valore">' +
                        descrHtml(piuSimile) + '</div>' },
                { html: '<div class="ci-label">Dati inseriti nella riga</div><div class="ci-valore">' +
                        escapeHtml(datiRiga) + '</div>' }
            ],
            pulsanti: [
                { etichetta: 'Usa l\'esistente', classe: 'btn-outline', value: 'usa' },
                { etichetta: 'Modifica l\'esistente', classe: 'btn-primary', value: 'modifica' },
                { etichetta: 'Crea un nuovo immobile', classe: 'btn-outline', value: 'nuovo' }
            ]
        });
        // "Usa l'esistente": il contratto viene collegato all'immobile già
        // registrato senza toccarne i dati (la riga serve solo a sceglierlo).
        if (scelta === 'usa') return piuSimile.id;
        if (scelta === 'modifica') {
            if (await aggiornaImmobileEsistente(piuSimile.id, dati)) {
                showToast('Immobile esistente aggiornato.', 'success');
                return piuSimile.id;
            }
            // Aggiornamento non riuscito: come prima si crea un nuovo immobile.
            return await upsertImmobile(dati);
        }
        if (scelta === 'nuovo') return await upsertImmobile(dati);
        // Finestrella chiusa senza scegliere: annulla il salvataggio.
        return IMMOBILE_ANNULLATO;
    } else {
        // Piu' immobili simili: si sceglie direttamente dalla lista. Ogni card ha
        // due azioni esplicite: USARE l'immobile così com'è (nessuna modifica)
        // oppure MODIFICARLO con i dati della riga.
        var elementi = simili.map(function(s, n) {
            return {
                html: '<div class="ci-num">' + (n + 1) + '</div>' +
                      '<div class="ci-valore">' + descrHtml(s.imm) + '</div>' +
                      '<div class="ci-badge">' + s.coincidenze + ' dat' + (s.coincidenze > 1 ? 'i' : 'o') +
                      ' catastal' + (s.coincidenze > 1 ? 'i' : 'e') + ' in comune</div>',
                azioni: [
                    { etichetta: 'Usa così com\'è', classe: 'btn-outline', value: { imm: s.imm, usa: true } },
                    { etichetta: 'Modifica con i dati della riga', classe: 'btn-primary', value: { imm: s.imm, usa: false } }
                ]
            };
        });
        var scelto = await apriDialogImmobile({
            titolo: simili.length + ' immobili simili trovati',
            icona: '<i class="fas fa-layer-group"></i>',
            riferimento: riferimento,
            testo: 'Scegli un immobile esistente: "Usa così com\'è" per collegarlo senza modificarlo, oppure "Modifica con i dati della riga" per aggiornarlo (dati inseriti: ' +
                   datiRiga + '). Se nessuno corrisponde, creane uno nuovo.',
            elementi: elementi,
            pulsanti: [
                { etichetta: 'Crea un nuovo immobile', classe: 'btn-outline', value: 'nuovo' }
            ]
        });
        if (scelto && scelto.usa) return scelto.imm.id;
        if (scelto && scelto.imm) {
            if (await aggiornaImmobileEsistente(scelto.imm.id, dati)) {
                showToast('Immobile esistente aggiornato.', 'success');
                return scelto.imm.id;
            }
            // Aggiornamento non riuscito: come prima si crea un nuovo immobile.
            return await upsertImmobile(dati);
        }
        if (scelto === 'nuovo') return await upsertImmobile(dati);
        // Finestrella chiusa senza scegliere: annulla il salvataggio.
        return IMMOBILE_ANNULLATO;
    }
    // Nessun immobile simile: crea direttamente un nuovo immobile.
    return await upsertImmobile(dati);
}

// --- Save/Update Contratto ---
async function saveContratto(editId) {
    // Blocca il salvataggio se i canoni non coprono l'intero periodo del contratto
    var coverageWarn = getCanoniCoverageWarning();
    if (coverageWarn) {
        updateCanoniCoverageWarning();
        showToast(coverageWarn, 'error');
        return;
    }

    // Obbligo di almeno un locatore e almeno un conduttore compilati
    // (una riga vuota, senza nome/cognome/CF/ragione sociale, non conta)
    function rowHasData(row, prefix) {
        var els = row.querySelectorAll('.' + prefix + '-nome, .' + prefix + '-cognome, .' + prefix + '-cf, .' + prefix + '-rs');
        for (var i = 0; i < els.length; i++) {
            if (els[i].value.trim() !== '') return true;
        }
        return false;
    }
    var locRowsCheck = document.querySelectorAll('#locatoriRowsContainer .locatore-row');
    var condRowsCheck = document.querySelectorAll('#conduttoriRowsContainer .conduttore-row');
    var hasLocatore = false, hasConduttore = false;
    locRowsCheck.forEach(function(r) { if (rowHasData(r, 'loc')) hasLocatore = true; });
    condRowsCheck.forEach(function(r) { if (rowHasData(r, 'cond')) hasConduttore = true; });
    if (!hasLocatore || !hasConduttore) {
        var missing = [];
        if (!hasLocatore) missing.push('almeno un locatore');
        if (!hasConduttore) missing.push('almeno un conduttore');
        showToast('Inserisci ' + missing.join(' e ') + ' per salvare il contratto.', 'error');
        return;
    }

    // Collect all locatori from dynamic rows (con le date del legame)
    var locRows = document.querySelectorAll('#locatoriRowsContainer .locatore-row');
    var locData = [];
    for (var i = 0; i < locRows.length; i++) {
        var row = locRows[i];
        var locTipo = (row.querySelector('input[type="radio"]:checked') || {}).value || 'pf';
        var locId = await upsertPersona({
            nome: locTipo === 'azienda' ? '' : (row.querySelector('.loc-nome') || {}).value.trim(),
            cognome: locTipo === 'azienda' ? '' : (row.querySelector('.loc-cognome') || {}).value.trim(),
            codice_fiscale: (row.querySelector('.loc-cf') || {}).value.trim(),
            ragione_sociale: locTipo === 'pf' ? '' : (row.querySelector('.loc-rs') || {}).value.trim()
        });
        if (locId) {
            locData.push({
                persona_id: locId,
                data_decorrenza: (row.querySelector('.loc-data-decorrenza') || {}).value || null,
                data_chiusura: (row.querySelector('.loc-data-chiusura') || {}).value || null
            });
        }
    }
    var locIds = locData.map(function(d) { return d.persona_id; });

    // Collect all conduttori from dynamic rows (con le date del legame)
    var condRows = document.querySelectorAll('#conduttoriRowsContainer .conduttore-row');
    var condData = [];
    for (var j = 0; j < condRows.length; j++) {
        var crow = condRows[j];
        var condTipo = (crow.querySelector('input[type="radio"]:checked') || {}).value || 'pf';
        var condId = await upsertPersona({
            nome: condTipo === 'azienda' ? '' : (crow.querySelector('.cond-nome') || {}).value.trim(),
            cognome: condTipo === 'azienda' ? '' : (crow.querySelector('.cond-cognome') || {}).value.trim(),
            codice_fiscale: (crow.querySelector('.cond-cf') || {}).value.trim(),
            ragione_sociale: condTipo === 'pf' ? '' : (crow.querySelector('.cond-rs') || {}).value.trim()
        });
        if (condId) {
            condData.push({
                persona_id: condId,
                data_decorrenza: (crow.querySelector('.cond-data-decorrenza') || {}).value || null,
                data_chiusura: (crow.querySelector('.cond-data-chiusura') || {}).value || null
            });
        }
    }
    var condIds = condData.map(function(d) { return d.persona_id; });

    // Collect all immobili from dynamic rows: una riga completamente vuota
    // (es. quella aggiunta con "Aggiungi Immobile" e mai compilata) viene
    // ignorata; per le righe compilate Indirizzo e Citta' sono obbligatori.
    function immValue(row, cls) {
        var el = row.querySelector(cls);
        return el ? el.value.trim() : '';
    }
    var immRows = document.querySelectorAll('#immobiliRowsContainer .immobile-row');
    // Prima si raccolgono le sole righe compilate (quelle del tutto vuote si
    // ignorano): serve a sapere quante sono, così la finestrella degli immobili
    // simili può indicare a quale riga si riferisce (es. "Immobile 2 di 3").
    var immRighe = [];
    for (var k = 0; k < immRows.length; k++) {
        var immRow = immRows[k];
        var immDati = {
            indirizzo: immValue(immRow, '.imm-indirizzo'),
            citta: immValue(immRow, '.imm-citta'),
            foglio: immValue(immRow, '.imm-foglio'),
            particella: immValue(immRow, '.imm-particella'),
            sub: immValue(immRow, '.imm-sub'),
            ape: ((immRow.querySelector('input[type="radio"]:checked') || {}).value || 'false') === 'true'
        };
        var immVuota = !immDati.indirizzo && !immDati.citta && !immDati.foglio &&
                       !immDati.particella && !immDati.sub;
        if (immVuota) continue;
        if (!immDati.indirizzo || !immDati.citta) {
            showToast('Completa Indirizzo e Città di ogni immobile (o elimina la riga vuota).', 'error');
            return;
        }
        immRighe.push(immDati);
    }
    var immIds = [];
    for (var r = 0; r < immRighe.length; r++) {
        // Propone di modificare un immobile esistente con dati catastali
        // coincidenti, invece di crearne un duplicato. Nella finestrella si
        // indica sempre a quale riga si riferisce.
        var riferimento = 'Immobile ' + (r + 1) + ' di ' + immRighe.length;
        var immIdRiga = await risolviImmobileDaRiga(immRighe[r], riferimento);
        // Finestrella chiusa senza scegliere: non salvare e torna al form.
        if (immIdRiga === IMMOBILE_ANNULLATO) return;
        if (immIdRiga) immIds.push(immIdRiga);
    }
    if (immIds.length === 0) {
        showToast('Inserisci almeno un immobile per salvare il contratto.', 'error');
        return;
    }

    var scadRinnovoEl = document.getElementById('cf_scadenza_rinnovo');

    var contrattoData = {
        identificativo: document.getElementById('cf_identificativo').value.trim(),
        data_decorrenza: document.getElementById('cf_decorrenza').value || null,
        data_scadenza: document.getElementById('cf_scadenza').value || null,
        data_scadenza_rinnovo: scadRinnovoEl ? (scadRinnovoEl.value || null) : null,
        data_chiusura: document.getElementById('cf_chiusura').value || null,
        locatore_id: locIds.length > 0 ? locIds[0] : null,
        conduttore_id: condIds.length > 0 ? condIds[0] : null,
        // Primo immobile anche nel vecchio campo singolo (compatibilita')
        immobile_id: immIds.length > 0 ? immIds[0] : null,
        note: document.getElementById('cf_note').value.trim()
    };

    var targetId = editId;
    if (targetId) {
        var vecchioContratto = appData.contratti.find(function(c) { return c.id === targetId; });
        // COPIA del contratto PRIMA dell'aggiornamento: l'oggetto in
        // appData viene subito dopo sovrascritto con i dati nuovi
        // (Object.assign) e senza copia la notifica "vecchia" verrebbe
        // congelata con la data già cambiata, quindi non comparirebbe mai.
        var vecchioSnapshot = vecchioContratto ? Object.assign({}, vecchioContratto) : null;
        var { error } = await db.from('contratti').update(contrattoData).eq('id', targetId);
        if (error) { console.error('Errore update contratto:', error); showToast('Errore salvataggio', 'error'); return; }
        var idx = appData.contratti.findIndex(function(c) { return c.id === targetId; });
        if (idx >= 0) Object.assign(appData.contratti[idx], contrattoData);
        // Se cambia la data di scadenza (o la scadenza rinnovo), la
        // notifica eventualmente visibile NON viene sostituita: viene
        // conservata come voce storica (testo e data originali, finché il
        // contratto è in corso) e per la NUOVA data arriverà una notifica
        // separata. Lo stato della notifica del contratto viene poi
        // azzerato (segno di lettura ed eventuale 'Elimina'): la notifica
        // per la NUOVA data viene considerata nuova e torna NON letta
        // anche lo stesso giorno, a qualunque data si passi (anche
        // tornando a una data già provata).
        if (vecchioSnapshot &&
            (vecchioSnapshot.data_scadenza !== contrattoData.data_scadenza ||
             vecchioSnapshot.data_scadenza_rinnovo !== contrattoData.data_scadenza_rinnovo)) {
            conservaNotificaContrattoVisibile(vecchioSnapshot);
            var notifKey = 'contratto_' + targetId;
            localStorage.removeItem('notifSeen_' + notifKey);
            localStorage.removeItem('notifDismissed_' + notifKey);
        }
    } else {
        var { data, error } = await db.from('contratti').insert(contrattoData).select('id').single();
        if (error) { console.error('Errore insert contratto:', error); showToast('Errore salvataggio', 'error'); return; }
        targetId = data.id;
        contrattoData.id = targetId;
        appData.contratti.push(contrattoData);
    }

    // --- Gestione Canoni Annuali ---
    // Delete existing canoni for this contract
    var oldCanoni = getCanoniByContratto(targetId);
    if (oldCanoni.length > 0) {
        var oldIds = oldCanoni.map(function(ca) { return ca.id; });
        await db.from('canoni_annuali').delete().in('id', oldIds);
        appData.canoni_annuali = appData.canoni_annuali.filter(function(ca) { return ca.contratto_id !== targetId; });
    }
    // Collect rows from form
    var rows = document.querySelectorAll('#canoniRowsContainer .canone-row');
    var newCanoni = [];
    rows.forEach(function(row) {
        var importo = parseImporto(row.querySelector('.canone-importo').value);
        var dataInizio = row.querySelector('.canone-data-inizio').value || null;
        var dataFine = row.querySelector('.canone-data-fine').value || null;
        var noteEl = row.querySelector('.canone-note');
        var noteCanone = noteEl ? (noteEl.value.trim() || null) : null;
        var cedolareSi = row.querySelector('.canone-cedolare-si');
        var taxCedolare = cedolareSi ? cedolareSi.checked : false;
        var taxPercentuale = parseImporto(row.querySelector('.canone-percentuale').value);
        var taxValoreAssoluto = parseImporto(row.querySelector('.canone-valore-assoluto').value);
        var aCaricoEl = row.querySelector('.canone-a-carico-di');
        var aCaricoDi = getCanoneACaricoDiValue(aCaricoEl ? aCaricoEl.value : null);
        newCanoni.push({
            contratto_id: targetId,
            importo: importo,
            data_inizio: dataInizio,
            data_fine: dataFine,
            note: noteCanone,
            tassazione_cedolare_secca: taxCedolare,
            percentuale: taxPercentuale,
            valore_assoluto: taxValoreAssoluto,
            a_carico_di: aCaricoDi
        });
    });
    // Insert new canoni
    if (newCanoni.length > 0) {
        var { data: insCanoni, error: errCanoni } = await db.from('canoni_annuali').insert(newCanoni).select();
        if (!errCanoni && insCanoni) {
            appData.canoni_annuali = appData.canoni_annuali.concat(insCanoni);
        }
    }

    // --- Creazione scadenze di pagamento per i canoni ---
    // Una scadenza per ogni canone senza cedolare secca (prima il canone 1,
    // poi il canone 2, ...): la decorrenza è la data di inizio del canone e il
    // trigger del DB calcola prossima_scadenza. In modifica le scadenze non
    // più valide (cedolare, oltre il termine del contratto, importo cambiato)
    // vengono prima ricalcolate/eliminate, poi quelle mancanti vengono
    // aggiunte senza duplicare quelle già presenti.
    if (editId) await ricalcolaScadenzeContratto(targetId);
    await syncScadenzePerCanoni(targetId, newCanoni, contrattoData.data_decorrenza);
    // Le scadenze appena create con data nel passato (es. contratto vecchio)
    // vengono subito archiviate come scadute.
    await autoCompleteScadenzePassate();

    // --- Gestione Locatori/Conduttori (tabelle ponte) ---
    // Delete old relations
    var oldLocRels = appData.contratto_locatori.filter(function(r) { return r.contratto_id === targetId; });
    if (oldLocRels.length > 0) {
        var oldLocIds = oldLocRels.map(function(r) { return r.id; });
        await db.from('contratto_locatori').delete().in('id', oldLocIds);
        appData.contratto_locatori = appData.contratto_locatori.filter(function(r) { return r.contratto_id !== targetId; });
    }
    var oldCondRels = appData.contratto_conduttori.filter(function(r) { return r.contratto_id === targetId; });
    if (oldCondRels.length > 0) {
        var oldCondIds = oldCondRels.map(function(r) { return r.id; });
        await db.from('contratto_conduttori').delete().in('id', oldCondIds);
        appData.contratto_conduttori = appData.contratto_conduttori.filter(function(r) { return r.contratto_id !== targetId; });
    }
    // Insert new relations (con le date di decorrenza/chiusura del legame)
    if (locData.length > 0) {
        var locInserts = locData.map(function(d) {
            return { contratto_id: targetId, persona_id: d.persona_id, data_decorrenza: d.data_decorrenza, data_chiusura: d.data_chiusura };
        });
        var { data: insLoc, error: errLoc } = await db.from('contratto_locatori').insert(locInserts).select();
        if (!errLoc && insLoc) appData.contratto_locatori = appData.contratto_locatori.concat(insLoc);
    }
    if (condData.length > 0) {
        var condInserts = condData.map(function(d) {
            return { contratto_id: targetId, persona_id: d.persona_id, data_decorrenza: d.data_decorrenza, data_chiusura: d.data_chiusura };
        });
        var { data: insCond, error: errCond } = await db.from('contratto_conduttori').insert(condInserts).select();
        if (!errCond && insCond) appData.contratto_conduttori = appData.contratto_conduttori.concat(insCond);
    }

    // --- Gestione Immobili (tabella ponte) ---
    var oldImmRels = appData.contratto_immobili.filter(function(r) { return r.contratto_id === targetId; });
    if (oldImmRels.length > 0) {
        var oldImmRelIds = oldImmRels.map(function(r) { return r.id; });
        await db.from('contratto_immobili').delete().in('id', oldImmRelIds);
        appData.contratto_immobili = appData.contratto_immobili.filter(function(r) { return r.contratto_id !== targetId; });
    }
    if (immIds.length > 0) {
        var immInserts = immIds.map(function(iId) {
            return { contratto_id: targetId, immobile_id: iId };
        });
        var { data: insImm, error: errImm } = await db.from('contratto_immobili').insert(immInserts).select();
        if (!errImm && insImm) appData.contratto_immobili = appData.contratto_immobili.concat(insImm);
    }

    closeModal();
    showToast(editId ? 'Contratto aggiornato!' : 'Contratto creato!', 'success');
    await refreshPage('contratti');
}



// --- Save Inquilino (Persona) ---
async function saveInquilino() {
    var d = {
        nome: document.getElementById('iqf_nome').value.trim(),
        cognome: document.getElementById('iqf_cognome').value.trim(),
        codice_fiscale: document.getElementById('iqf_cf').value.trim(),
        ragione_sociale: document.getElementById('iqf_rs').value.trim()
    };
    var { data: insData, error } = await db.from('anagrafica_persona').insert(d).select('id').single();
    if (error) { showToast('Errore', 'error'); return; }
    d.id = insData.id;
    appData.persone.push(d);
    closeModal();
    showToast('Inquilino salvato!', 'success');
}

// Mostra/nasconde i campi in base al tipo di anagrafica selezionato
// Legge il tipo dell'anagrafica (radio in creazione, campo nascosto in modifica)
function getPersonaFormType() {
    var radio = document.querySelector('input[name="pf_tipo"]:checked');
    if (radio) return radio.value;
    var hidden = document.getElementById('pf_tipo');
    if (hidden) return hidden.value;
    return 'pf';
}

function togglePersonaType() {
    var isAzienda = getPersonaFormType() === 'azienda';
    var grpCog = document.getElementById('pfGrpCognome');
    var grpNom = document.getElementById('pfGrpNome');
    var grpRs = document.getElementById('pfGrpRs');
    if (grpCog) grpCog.style.display = isAzienda ? 'none' : '';
    if (grpNom) grpNom.style.display = isAzienda ? 'none' : '';
    if (grpRs) grpRs.style.display = isAzienda ? '' : 'none';
}

// --- Save/Update Persona (dalla lista anagrafiche) ---
async function savePersona(id) {
    var isAzienda = getPersonaFormType() === 'azienda';
    var d;
    if (isAzienda) {
        d = {
            nome: '',
            cognome: '',
            codice_fiscale: document.getElementById('pf_cf').value.trim() || null,
            ragione_sociale: document.getElementById('pf_rs').value.trim() || null
        };
    } else {
        d = {
            nome: document.getElementById('pf_nome').value.trim(),
            cognome: document.getElementById('pf_cognome').value.trim(),
            codice_fiscale: document.getElementById('pf_cf').value.trim() || null,
            ragione_sociale: null
        };
    }

    // Nella Nuova Anagrafica il Codice Fiscale è obbligatorio
    if (!id && !d.codice_fiscale) {
        showToast('Il Codice Fiscale è obbligatorio', 'error');
        return;
    }

    if (id) {
        var { error } = await db.from('anagrafica_persona').update(d).eq('id', id);
        if (error) { console.error('Errore update persona:', error); showToast('Errore salvataggio', 'error'); return; }
        var idx = appData.persone.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.persone[idx], d);
    } else {
        var { data, error } = await db.from('anagrafica_persona').insert(d).select('id').single();
        if (error) { console.error('Errore insert persona:', error); showToast('Errore salvataggio', 'error'); return; }
        appData.persone.push({ id: data.id, ...d });
    }
    closeModal();
    openModal(document.getElementById('modal')._returnToList || 'listaPersone');
    showToast('Persona salvata!', 'success');
}

// --- Save/Update Immobile (dalla lista immobili) ---
async function saveImmobile(id) {
    var d = {
        indirizzo: document.getElementById('if_indirizzo').value.trim(),
        citta: document.getElementById('if_citta').value.trim(),
        foglio: document.getElementById('if_foglio').value.trim() || null,
        particella: document.getElementById('if_particella').value.trim() || null,
        sub: document.getElementById('if_sub').value.trim() || null,
        ape: document.querySelector('input[name="if_ape"]:checked').value === 'true'
    };

    // Nel Nuovo Immobile foglio, particella e sub sono obbligatori
    if (!id && (!d.foglio || !d.particella || !d.sub)) {
        showToast('Foglio, Particella e Sub sono obbligatori', 'error');
        return;
    }

    if (id) {
        var { error } = await db.from('immobili').update(d).eq('id', id);
        if (error) { console.error('Errore update immobile:', error); showToast('Errore salvataggio', 'error'); return; }
        var idx = appData.immobili.findIndex(function(x) { return x.id === id; });
        if (idx >= 0) Object.assign(appData.immobili[idx], d);
    } else {
        var { data, error } = await db.from('immobili').insert(d).select('id').single();
        if (error) { console.error('Errore insert immobile:', error); showToast('Errore salvataggio', 'error'); return; }
        appData.immobili.push({ id: data.id, ...d });
    }
    closeModal();
    openModal(document.getElementById('modal')._returnToList || 'listaImmobili');
    showToast('Immobile salvato!', 'success');
}

// --- Delete Operations ---
async function deletePersona(id) {
    var { error } = await db.from('anagrafica_persona').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.persone = appData.persone.filter(function(p) { return p.id !== id; });
    appData.contratto_locatori = appData.contratto_locatori.filter(function(r) { return r.persona_id !== id; });
    appData.contratto_conduttori = appData.contratto_conduttori.filter(function(r) { return r.persona_id !== id; });
    closeModal();
    openModal('listaPersone');
    showToast('Persona eliminata', 'info');
}

async function deleteImmobile(id) {
    var { error } = await db.from('immobili').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    appData.immobili = appData.immobili.filter(function(i) { return i.id !== id; });
    // La riga nella tabella ponte viene rimossa dal DB (ON DELETE CASCADE):
    // qui si aggiorna solo la cache locale
    appData.contratto_immobili = appData.contratto_immobili.filter(function(r) { return r.immobile_id !== id; });
    closeModal();
    openModal('listaImmobili');
    showToast('Immobile eliminato', 'info');
}

async function deleteContratto(id) {
    // 1. Elimina prima i record collegati nelle tabelle figlie
    await db.from('contratto_locatori').delete().eq('contratto_id', id);
    await db.from('contratto_conduttori').delete().eq('contratto_id', id);
    await db.from('contratto_immobili').delete().eq('contratto_id', id);
    await db.from('scadenze').delete().eq('contratto_id', id);
    await db.from('canoni_annuali').delete().eq('contratto_id', id);
    // 2. Elimina il contratto
    var { error } = await db.from('contratti').delete().eq('id', id);
    if (error) { showToast('Errore eliminazione: ' + error.message, 'error'); return; }
    // 3. Aggiorna la cache locale
    appData.contratti = appData.contratti.filter(function(c) { return c.id !== id; });
    appData.scadenze = appData.scadenze.filter(function(s) { return s.contratto_id !== id; });
    appData.canoni_annuali = appData.canoni_annuali.filter(function(ca) { return ca.contratto_id !== id; });
    appData.contratto_locatori = appData.contratto_locatori.filter(function(r) { return r.contratto_id !== id; });
    appData.contratto_conduttori = appData.contratto_conduttori.filter(function(r) { return r.contratto_id !== id; });
    appData.contratto_immobili = appData.contratto_immobili.filter(function(r) { return r.contratto_id !== id; });
    // Rimuove anche le eventuali notifiche storiche conservate per il contratto
    var storicoStore = getNotifStoriche();
    if (storicoStore['contratto_' + id]) {
        delete storicoStore['contratto_' + id];
        saveNotifStoriche(storicoStore);
    }
    showToast('Contratto eliminato', 'info');
    await refreshPage('contratti');
}







// --- Filtro per scadenza (contratti che scadono esattamente tra N giorni) ---
function openDecorrenzaModal() {
    document.getElementById('decorrenzaDays').value = '';
    renderContratti(); // torna alla lista completa
    document.getElementById('decorrenzaModalOverlay').classList.add('active');
    setTimeout(function() { document.getElementById('decorrenzaDays').focus(); }, 50);
}
function closeDecorrenzaModal() {
    document.getElementById('decorrenzaModalOverlay').classList.remove('active');
}
function applyDecorrenzaFilter() {
    var days = parseInt(document.getElementById('decorrenzaDays').value, 10);
    if (!days || days < 1) {
        showToast('Inserisci un numero di giorni valido (almeno 1)', 'error');
        return;
    }
    var oggi = new Date();
    function toISO(d) {
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var g = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + g;
    }
    // Data di scadenza cercata = oggi + N giorni
    var target = new Date(oggi);
    target.setDate(target.getDate() + days);
    var targetISO = toISO(target);

    // Mostra i contratti (non chiusi) la cui scadenza effettiva
    // (rinnovo se presente, altrimenti scadenza) coincide con tale data
    var filtered = appData.contratti.filter(function(c) {
        if (c.data_chiusura) return false;
        var scad = getContrattoScadenzaEffettiva(c);
        if (!scad) return false;
        return scad === targetISO;
    });
    closeDecorrenzaModal();
    renderContrattiList(filtered);
}

// --- Reset filtro contratti: svuota i campi del filtro e mostra di nuovo la lista completa ---
function resetContrattiFilter() {
    resetFilterModal();
    renderContratti();
    showToast('Lista contratti ripristinata', 'success');
}

// ============================================
// RENDERING
// ============================================

// --- Render Contratti ---
async function renderContratti() {
    renderContrattiList(appData.contratti);
}
// Ordinamento dei contratti usato nella lista: prima i locatori, poi i
// conduttori, con la regola dei soggetti (Cognome o ragione sociale per le
// aziende, poi Ragione Sociale e Nome), senza separare persone e aziende.
// Se un contratto ha più locatori/conduttori si confrontano le sequenze.
// Usato sia dalla tabella a video sia dall'esportazione Excel.
function ordinaContrattiPerLista(list) {
    function chiave(c) {
        var chiaviPersone = function(persone) {
            return persone.map(function(p) { return chiaveOrdinamentoSoggetto(p); });
        };
        return {
            locatori: chiaviPersone(getLocatoriByContratto(c.id)),
            conduttori: chiaviPersone(getConduttoriByContratto(c.id))
        };
    }
    return list.slice().sort(function(a, b) {
        var ka = chiave(a), kb = chiave(b);
        var cmp = confrontaSequenzeSoggetti(ka.locatori, kb.locatori);
        if (cmp !== 0) return cmp;
        return confrontaSequenzeSoggetti(ka.conduttori, kb.conduttori);
    });
}

// Ultima lista di contratti disegnata (filtrata e ordinata): la usa
// l'esportazione Excel per esportare esattamente ciò che si vede a video.
var ultimaListaContratti = null;

function renderContrattiList(list) {
    var filtered = ordinaContrattiPerLista(list);
    ultimaListaContratti = filtered;

    // Table view
    var tbody = document.getElementById('contractsTableBody');
    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4"><div class="empty-state"><i class="fas fa-file-contract"></i><p>Nessun contratto trovato</p></div></td></tr>';
    } else {
        tbody.innerHTML = filtered.map(function(c) {
            // Contratti scaduti o chiusi: l'intera riga viene evidenziata in
            // rosso (stesse classi di avviso usate nella lista Scadenze), cosi'
            // si distinguono subito da quelli ancora in corso. Il tooltip sulla
            // riga dice se il contratto e' scaduto oppure chiuso.
            var statoContratto = calcContrattoStato(c);
            var rowAttr = '';
            if (statoContratto === 'scaduto') rowAttr = ' class="alert-contratto-scaduto" title="Contratto scaduto"';
            else if (statoContratto === 'chiuso') rowAttr = ' class="alert-contratto-chiuso" title="Contratto chiuso"';
            return '<tr' + rowAttr + '><td>' + getLocatoriCognomeNomeLabel(c.id) + '</td><td>' + getConduttoriCognomeNomeLabel(c.id) + '</td><td>' + getImmobiliLabel(c.id) + '</td><td><div class="td-actions"><button data-action="pdf-contratto" data-id="' + c.id + '" title="PDF Completo"><i class="fas fa-file-pdf"></i></button><button data-action="view-contratto" data-id="' + c.id + '" title="Dettagli"><i class="fas fa-eye"></i></button><button data-action="edit-contratto" data-id="' + c.id + '" title="Modifica"><i class="fas fa-edit"></i></button><button class="danger" data-action="delete-contratto" data-id="' + c.id + '" title="Elimina"><i class="fas fa-trash"></i></button></div></td></tr>';
        }).join('');
    }
}






// ============================================
// EXPORT EXCEL CONTRATTI
// ============================================
// Genera un vero file Excel (.xlsx) con i contratti MOSTRATI a video: se e'
// attivo un filtro (ricerca o scadenza entro N giorni) il file contiene solo
// quei contratti, nello stesso ordine della tabella. Per ogni contratto
// riporta le informazioni principali e lo STATO (Attivo / Scaduto / Chiuso)
// evidenziato con un colore. Nessuna libreria esterna, nessun bisogno di internet.

// Data nel formato italiano gg/mm/aaaa (usata nel titolo del foglio Excel).
function formatDateExcel(d) {
    if (!d) return '';
    var s = String(d);
    var iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (iso) return iso[3] + '/' + iso[2] + '/' + iso[1];
    var dt = new Date(s);
    if (isNaN(dt.getTime())) return s;
    var p = function(n) { return String(n).padStart(2, '0'); };
    return p(dt.getDate()) + '/' + p(dt.getMonth() + 1) + '/' + dt.getFullYear();
}

// Data 'YYYY-MM-DD' -> numero seriale di Excel (giorni dal 30/12/1899): cosi'
// Excel la tratta come VERA data (ordinabile e formattabile).
function dataExcelSeriale(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    if (!m) return null;
    return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) + 25569;
}

function escXml(v) {
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

// Lettera di colonna Excel da un indice 1-based (1 -> A, 27 -> AA)
function colLetter(n) {
    var s = '';
    while (n > 0) {
        var r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

// ============================================
// Costruzione di un .xlsx senza librerie esterne
// ============================================
// Un file .xlsx e' in realta' un archivio ZIP di file XML. Qui lo ZIP viene
// scritto a mano con il metodo "stored" (senza compressione): basta per Excel,
// non richiede internet e non fa comparire l'avviso di formato non valido che
// si vede aprendo un file HTML rinominato .xls.
var CRC32_TABELLA = (function() {
    var t = [];
    for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
    }
    return t;
})();
function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC32_TABELLA[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function u16(arr, v) { arr.push(v & 0xFF, (v >>> 8) & 0xFF); }
function u32(arr, v) { arr.push(v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF); }

// files: [{ nome: '...', testo: '...' }] -> Blob del file .xlsx
function creaXlsxBlob(files) {
    var enc = new TextEncoder();
    var ora = new Date();
    var dosTime = ((ora.getHours() & 0x1F) << 11) | ((ora.getMinutes() & 0x3F) << 5) | ((ora.getSeconds() >> 1) & 0x1F);
    var dosDate = (((ora.getFullYear() - 1980) & 0x7F) << 9) | (((ora.getMonth() + 1) & 0x0F) << 5) | (ora.getDate() & 0x1F);

    var pezzi = [];
    var centrali = [];
    var offset = 0;

    files.forEach(function(f) {
        var nome = enc.encode(f.nome);
        var dati = enc.encode(f.testo);
        var crc = crc32(dati);

        var loc = [];
        u32(loc, 0x04034b50);
        u16(loc, 20);          // versione necessaria
        u16(loc, 0);           // flag
        u16(loc, 0);           // metodo: stored
        u16(loc, dosTime);
        u16(loc, dosDate);
        u32(loc, crc);
        u32(loc, dati.length); // dimensione compressa
        u32(loc, dati.length); // dimensione non compressa
        u16(loc, nome.length);
        u16(loc, 0);           // extra
        var header = new Uint8Array(loc);
        pezzi.push(header, nome, dati);

        var cent = [];
        u32(cent, 0x02014b50);
        u16(cent, 20);         // versione che ha creato il file
        u16(cent, 20);         // versione necessaria
        u16(cent, 0);          // flag
        u16(cent, 0);          // metodo
        u16(cent, dosTime);
        u16(cent, dosDate);
        u32(cent, crc);
        u32(cent, dati.length);
        u32(cent, dati.length);
        u16(cent, nome.length);
        u16(cent, 0);          // extra
        u16(cent, 0);          // commento
        u16(cent, 0);          // disco
        u16(cent, 0);          // attributi interni
        u32(cent, 0);          // attributi esterni
        u32(cent, offset);     // posizione dell'header locale
        centrali.push(new Uint8Array(cent), nome);

        offset += header.length + nome.length + dati.length;
    });

    var dimCentrali = centrali.reduce(function(s, a) { return s + a.length; }, 0);
    var eocd = [];
    u32(eocd, 0x06054b50);
    u16(eocd, 0);              // disco
    u16(eocd, 0);              // disco con la directory centrale
    u16(eocd, files.length);   // voci su questo disco
    u16(eocd, files.length);   // voci totali
    u32(eocd, dimCentrali);
    u32(eocd, offset);
    u16(eocd, 0);              // commento

    return new Blob(pezzi.concat(centrali, [new Uint8Array(eocd)]),
        { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// --- Parti XML fisse del file .xlsx (tipi, relazioni, workbook, stili) ---
var XLSX_CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';

var XLSX_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

var XLSX_WORKBOOK = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Contratti" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';

var XLSX_WORKBOOK_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

// Indici degli stili (cellXfs) usati nel foglio:
//  0 normale | 1 intestazione | 2 titolo | 3 riepilogo
//  4 testo | 5 valuta | 6 data | 7 numero intero
//  8 stato Attivo | 9 stato Scaduto | 10 stato Chiuso
var S_NORMALE = 0, S_HEAD = 1, S_TITOLO = 2, S_RIEPILOGO = 3, S_TESTO = 4,
    S_EURO = 5, S_DATA = 6, S_INTERO = 7, S_ATTIVO = 8, S_SCADUTO = 9, S_CHIUSO = 10;

var XLSX_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3">' +
      '<numFmt numFmtId="164" formatCode="#,##0.00"/>' +
      '<numFmt numFmtId="165" formatCode="dd/mm/yyyy"/>' +
      '<numFmt numFmtId="166" formatCode="#,##0"/>' +
    '</numFmts>' +
    '<fonts count="7">' +
      '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF166534"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF991B1B"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF334155"/><name val="Calibri"/><family val="2"/></font>' +
    '</fonts>' +
    '<fills count="6">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right>' +
        '<top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="11">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
      '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
      '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="6" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normale" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

// Una cella: { t: 's' testo | 'n' numero | 'd' data, v: valore, s: indice stile }
function cellaXml(ref, cella) {
    if (!cella) return '';
    if (cella.t === 'n' || cella.t === 'd') {
        if (cella.v == null || cella.v === '' || (typeof cella.v === 'number' && !isFinite(cella.v))) return '';
        return '<c r="' + ref + '" s="' + cella.s + '"><v>' + cella.v + '</v></c>';
    }
    if (cella.v == null || String(cella.v) === '') return '';
    return '<c r="' + ref + '" s="' + cella.s + '" t="inlineStr"><is><t xml:space="preserve">' +
        escXml(cella.v) + '</t></is></c>';
}
function rigaXlsx(nRiga, celle) {
    var xml = '';
    for (var i = 0; i < celle.length; i++) {
        xml += cellaXml(colLetter(i + 1) + nRiga, celle[i]);
    }
    if (xml === '') return '';
    return '<row r="' + nRiga + '">' + xml + '</row>';
}

function exportContrattiExcel() {
    // Rispetta il filtro attivo: esporta l'ultima lista disegnata a video
    // (renderContrattiList), con lo stesso ordine; senza filtro sono tutti.
    var list = ultimaListaContratti || ordinaContrattiPerLista(appData.contratti);
    if (!list || list.length === 0) {
        showToast('Nessun contratto da esportare', 'error');
        return;
    }

    // Stile della cella in base allo stato del contratto
    var STILI_STATO = { attivo: S_ATTIVO, scaduto: S_SCADUTO, chiuso: S_CHIUSO };
    var ETICHETTA_STATO = { attivo: 'Attivo', scaduto: 'Scaduto', chiuso: 'Chiuso' };

    var COLONNE = [
        'Identificativo', 'Stato', 'Rimanenza',
        'Data Decorrenza', 'Data Scadenza', 'Scadenza Rinnovo', 'Data Chiusura',
        'Locatori', 'Cod. Fiscale Locatori',
        'Conduttori', 'Cod. Fiscale Conduttori',
        'Immobili', 'Foglio/Particella/Sub',
        'Canone Annuo Attuale (€)', 'Tassazione Attuale', 'N. Annualità Canone', 'Note'
    ];
    // Larghezza (in caratteri) delle colonne nel foglio Excel
    var LARGHEZZE = [18, 12, 18, 14, 14, 16, 14, 30, 24, 30, 24, 44, 20, 20, 28, 14, 44];

    var conteggi = { attivo: 0, scaduto: 0, chiuso: 0 };

    // Una riga per contratto: t 's' testo, 'n' numero, 'd' data (seriale Excel)
    var righeDati = list.map(function(c) {
        var stato = calcContrattoStato(c);
        var stileStato = STILI_STATO[stato] || S_CHIUSO;
        conteggi[stato] = (conteggi[stato] || 0) + 1;

        var scadEff = getContrattoScadenzaEffettiva(c);
        var giorni = scadEff ? daysUntil(scadEff) : null;
        var rimanenza;
        if (c.data_chiusura) rimanenza = 'Chiuso';
        else if (giorni === null) rimanenza = '';
        else if (giorni > 0) rimanenza = giorni + ' giorni';
        else if (giorni === 0) rimanenza = 'Scade oggi';
        else rimanenza = 'Scaduto da ' + Math.abs(giorni) + ' giorni';

        var locs = getLocatoriByContratto(c.id);
        var conds = getConduttoriByContratto(c.id);
        var imms = getImmobiliRelsByContratto(c.id);
        var canone = getCanoneAttuale(c.id);
        var cf = function(p) { return p.codice_fiscale || ''; };

        return [
            { t: 's', s: S_TESTO,    v: c.identificativo || '#' + c.id },
            { t: 's', s: stileStato, v: ETICHETTA_STATO[stato] || stato },
            { t: 's', s: stileStato, v: rimanenza },
            { t: 'd', s: S_DATA,     v: dataExcelSeriale(c.data_decorrenza) },
            { t: 'd', s: S_DATA,     v: dataExcelSeriale(c.data_scadenza) },
            { t: 'd', s: S_DATA,     v: dataExcelSeriale(c.data_scadenza_rinnovo) },
            { t: 'd', s: S_DATA,     v: dataExcelSeriale(c.data_chiusura) },
            { t: 's', s: S_TESTO,    v: locs.length ? locs.map(getPersonaCognomeNomeLabel).join(', ') : 'N/A' },
            { t: 's', s: S_TESTO,    v: locs.map(cf).filter(Boolean).join(', ') },
            { t: 's', s: S_TESTO,    v: conds.length ? conds.map(getPersonaCognomeNomeLabel).join(', ') : 'N/A' },
            { t: 's', s: S_TESTO,    v: conds.map(cf).filter(Boolean).join(', ') },
            { t: 's', s: S_TESTO,    v: imms.length ? imms.map(function(i) { return i.indirizzo + ', ' + i.citta; }).join(' | ') : 'N/A' },
            { t: 's', s: S_TESTO,    v: imms.map(function(i) {
                return [i.foglio, i.particella, i.sub].filter(Boolean).join('/');
            }).filter(Boolean).join(' | ') },
            { t: 'n', s: S_EURO,     v: canone ? canone.importo : null },
            { t: 's', s: S_TESTO,    v: canone ? getCanoneTaxLabel(canone) : '-' },
            { t: 'n', s: S_INTERO,   v: getCanoniByContratto(c.id).length },
            { t: 's', s: S_TESTO,    v: c.note || '' }
        ];
    });

    var adesso = new Date();
    var p = function(n) { return String(n).padStart(2, '0'); };
    var istante = formatDateExcel(toLocalDateStr(adesso)) + ' ' + p(adesso.getHours()) + ':' + p(adesso.getMinutes());
    var filtroAttivo = list.length !== appData.contratti.length;
    var titolo = 'Elenco contratti - esportato il ' + istante +
        ' (' + (filtroAttivo ? 'filtro attivo: ' : 'tutti i contratti: ') + list.length + ')';
    var riepilogo = 'Riepilogo: ' + conteggi.attivo + ' attivi · ' +
        conteggi.scaduto + ' scaduti · ' + conteggi.chiuso + ' chiusi';

    var nCol = COLONNE.length;

    // Larghezza delle colonne del foglio
    var colsXml = '';
    for (var ci = 0; ci < nCol; ci++) {
        colsXml += '<col min="' + (ci + 1) + '" max="' + (ci + 1) + '" width="' + LARGHEZZE[ci] + '" customWidth="1"/>';
    }

    // Foglio: riga 1 titolo, riga 2 intestazioni, poi i dati, poi il riepilogo
    var righeXml = rigaXlsx(1, [{ t: 's', s: S_TITOLO, v: titolo }]);
    righeXml += rigaXlsx(2, COLONNE.map(function(t) { return { t: 's', s: S_HEAD, v: t }; }));
    righeDati.forEach(function(celle, i) { righeXml += rigaXlsx(3 + i, celle); });
    var ultimaRigaDati = 2 + righeDati.length;
    righeXml += rigaXlsx(ultimaRigaDati + 2, [{ t: 's', s: S_RIEPILOGO, v: riepilogo }]);

    var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0">' +
          '<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>' +
        '</sheetView></sheetViews>' +
        '<sheetFormatPr defaultRowHeight="15"/>' +
        '<cols>' + colsXml + '</cols>' +
        '<sheetData>' + righeXml + '</sheetData>' +
        '<autoFilter ref="A2:' + colLetter(nCol) + ultimaRigaDati + '"/>' +
        '</worksheet>';

    var blob = creaXlsxBlob([
        { nome: '[Content_Types].xml', testo: XLSX_CONTENT_TYPES },
        { nome: '_rels/.rels', testo: XLSX_RELS },
        { nome: 'xl/workbook.xml', testo: XLSX_WORKBOOK },
        { nome: 'xl/_rels/workbook.xml.rels', testo: XLSX_WORKBOOK_RELS },
        { nome: 'xl/styles.xml', testo: XLSX_STYLES },
        { nome: 'xl/worksheets/sheet1.xml', testo: sheetXml }
    ]);

    var nomeFile = 'Gestione_Contratti_Elenco_' + toLocalDateStr(adesso) + '_' +
        p(adesso.getHours()) + p(adesso.getMinutes()) + '.xlsx';
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nomeFile;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Elenco contratti esportato: ' + nomeFile + ' (nella cartella Download).', 'success', 8000);
}

// ============================================
// EXPORT EXCEL ANAGRAFICHE / IMMOBILI
// ============================================
// Stessa tecnica dell'export contratti: un vero file .xlsx scritto a mano
// (archivio ZIP di file XML), senza librerie esterne e senza internet.
// Esportano TUTTE le righe della lista, nello stesso ordine della finestrella.

// Workbook con un solo foglio, col nome indicato.
function xlsxWorkbookXml(nomeFoglio) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + escXml(nomeFoglio) + '" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>';
}

// Foglio generico: titolo in riga 1, intestazioni in riga 2, dati dalla riga 3,
// riepilogo (facoltativo) due righe sotto l'ultimo dato.
function creaXlsxListaBlob(nomeFoglio, titolo, colonne, larghezze, righeDati, riepilogo) {
    var nCol = colonne.length;
    var colsXml = '';
    for (var ci = 0; ci < nCol; ci++) {
        colsXml += '<col min="' + (ci + 1) + '" max="' + (ci + 1) + '" width="' + larghezze[ci] + '" customWidth="1"/>';
    }

    var ultimaRigaDati = 2 + righeDati.length;
    var righeXml = rigaXlsx(1, [{ t: 's', s: S_TITOLO, v: titolo }]);
    righeXml += rigaXlsx(2, colonne.map(function(t) { return { t: 's', s: S_HEAD, v: t }; }));
    righeDati.forEach(function(celle, i) { righeXml += rigaXlsx(3 + i, celle); });
    if (riepilogo) righeXml += rigaXlsx(ultimaRigaDati + 2, [{ t: 's', s: S_RIEPILOGO, v: riepilogo }]);

    var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0">' +
          '<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>' +
        '</sheetView></sheetViews>' +
        '<sheetFormatPr defaultRowHeight="15"/>' +
        '<cols>' + colsXml + '</cols>' +
        '<sheetData>' + righeXml + '</sheetData>' +
        '<autoFilter ref="A2:' + colLetter(nCol) + ultimaRigaDati + '"/>' +
        '</worksheet>';

    return creaXlsxBlob([
        { nome: '[Content_Types].xml', testo: XLSX_CONTENT_TYPES },
        { nome: '_rels/.rels', testo: XLSX_RELS },
        { nome: 'xl/workbook.xml', testo: xlsxWorkbookXml(nomeFoglio) },
        { nome: 'xl/_rels/workbook.xml.rels', testo: XLSX_WORKBOOK_RELS },
        { nome: 'xl/styles.xml', testo: XLSX_STYLES },
        { nome: 'xl/worksheets/sheet1.xml', testo: sheetXml }
    ]);
}

// Scarica il file .xlsx nella cartella Download del browser
function scaricaXlsx(blob, baseNome, messaggio) {
    var adesso = new Date();
    var p = function(n) { return String(n).padStart(2, '0'); };
    var nomeFile = baseNome + '_' + toLocalDateStr(adesso) + '_' +
        p(adesso.getHours()) + p(adesso.getMinutes()) + '.xlsx';
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nomeFile;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(messaggio + ': ' + nomeFile + ' (nella cartella Download).', 'success', 8000);
}

// Data + ora dell'esportazione, per il titolo del foglio
function istanteExcel() {
    var adesso = new Date();
    var p = function(n) { return String(n).padStart(2, '0'); };
    return formatDateExcel(toLocalDateStr(adesso)) + ' ' + p(adesso.getHours()) + ':' + p(adesso.getMinutes());
}

function exportPersoneExcel() {
    var list = ordinaPersonePerLista(dedupPersone(appData.persone));
    if (!list || list.length === 0) {
        showToast('Nessuna anagrafica da esportare', 'error');
        return;
    }

    var COLONNE = ['Cognome / Ragione Sociale', 'Nome', 'Codice Fiscale'];
    var LARGHEZZE = [40, 26, 20];
    var aziende = 0;

    var righeDati = list.map(function(p) {
        // Come nella lista: per le aziende la ragione sociale sta nella colonna
        // "Cognome / Ragione Sociale" e il Nome resta vuoto.
        var isAzienda = p.ragione_sociale && !p.nome && !p.cognome;
        if (isAzienda) aziende++;
        return [
            { t: 's', s: S_TESTO, v: isAzienda ? (p.ragione_sociale || '') : (p.cognome || '') },
            { t: 's', s: S_TESTO, v: isAzienda ? '' : (p.nome || '') },
            { t: 's', s: S_TESTO, v: p.codice_fiscale || '' }
        ];
    });

    var titolo = 'Elenco anagrafiche persone - esportato il ' + istanteExcel() +
        ' (' + list.length + ' anagrafiche)';
    var riepilogo = 'Riepilogo: ' + (list.length - aziende) + ' persone fisiche · ' + aziende + ' aziende';

    var blob = creaXlsxListaBlob('Anagrafiche', titolo, COLONNE, LARGHEZZE, righeDati, riepilogo);
    scaricaXlsx(blob, 'Gestione_Contratti_Anagrafiche', 'Elenco anagrafiche esportato');
}

function exportDelegheExcel() {
    var list = ordinaDeleghePerLista(appData.deleghe);
    if (list.length === 0) {
        showToast('Nessuna delega da esportare', 'error');
        return;
    }

    var COLONNE = ['Delegante', 'Scadenza'];
    var LARGHEZZE = [60, 20];

    var righeDati = list.map(function(d) {
        var scadenza = getDelegaScadenzaImminente(d);
        return [
            { t: 's', s: S_TESTO, v: getDelegaLabel(d) },
            { t: 's', s: S_TESTO, v: scadenza ? formatDateExcel(scadenza) : '' }
        ];
    });

    var titolo = 'Elenco deleghe - esportato il ' + istanteExcel() + ' (' + list.length + ' deleghe)';
    var blob = creaXlsxListaBlob('Deleghe', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Deleghe', 'Elenco deleghe esportato');
}

// Esporta in Excel l'elenco dei servizi di firma digitale, nello stesso ordine
// della tabella a video (Soggetto, Codice Fiscale, Scadenza Firma, Restituzione).
// Esporta la vista attualmente mostrata nell'Elenco: se è scelta una parte
// esporta solo i servizi con quella parte compilata e le sue colonne.
function exportServiziFirmaExcel() {
    var sel = document.getElementById('filterFirmaSezione');
    var sezione = sel ? sel.value : '';
    var sez = COLONNE_ELENCO_FIRMA.filter(function(x) { return x.nome === sezione; })[0] || null;

    var list = (appData.servizi_firma || []).slice().sort(confrontaServiziFirma);
    if (sez) {
        list = list.filter(function(s) {
            return getStatoSezioniServizioFirma(s).some(function(st) { return st.nome === sez.nome; });
        });
    }
    if (list.length === 0) {
        showToast(sez ? 'Nessun servizio con ' + sez.titolo + ' compilata da esportare' : 'Nessun servizio da esportare', 'error');
        return;
    }

    var COLONNE, LARGHEZZE, righeDati;
    if (sez) {
        COLONNE = ['Cognome', 'Nome'];
        LARGHEZZE = [28, 28];
        sez.colonne.forEach(function(col) {
            COLONNE.push(col.label);
            LARGHEZZE.push(col.tipo === 'data' ? 18 : (col.tipo === 'bool' || col.tipo === 'compilato') ? 12 : 22);
        });
        var valoreExcel = function(col, s) {
            var val = s ? s[col.campo] : null;
            if (col.tipo === 'bool') return val ? 'Sì' : 'No';
            if (col.tipo === 'righe') {
                var testoRighe = adeTestoRighe(val, ', ');
                return testoRighe === '-' ? '' : testoRighe;
            }
            if (col.tipo === 'compilato') return val != null && String(val).trim() !== '' ? 'Sì' : 'No';
            if (col.tipo === 'data') return val ? formatDateExcel(val) : '';
            return val == null ? '' : String(val);
        };
        righeDati = list.map(function(s) {
            var celle = [
                { t: 's', s: S_TESTO, v: s.cognome || '' },
                { t: 's', s: S_TESTO, v: s.nome || '' }
            ];
            sez.colonne.forEach(function(col) {
                celle.push({ t: 's', s: S_TESTO, v: valoreExcel(col, s) });
            });
            return celle;
        });
    } else {
        COLONNE = ['Cognome', 'Nome', 'Compilati', 'Scadenza Firma', 'Restituzione'];
        LARGHEZZE = [28, 28, 34, 18, 18];
        righeDati = list.map(function(s) {
            var compilati = getStatoSezioniServizioFirma(s).map(function(st) {
                return st.nome + ': ' + (st.compilati === st.totale ? 'completa' : st.compilati + '/' + st.totale);
            }).join(' - ');
            return [
                { t: 's', s: S_TESTO, v: s.cognome || '' },
                { t: 's', s: S_TESTO, v: s.nome || '' },
                { t: 's', s: S_TESTO, v: compilati },
                { t: 's', s: S_TESTO, v: s.firma_data_scadenza ? formatDateExcel(s.firma_data_scadenza) : '' },
                { t: 's', s: S_TESTO, v: s.firma_data_restituzione ? formatDateExcel(s.firma_data_restituzione) : '' }
            ];
        });
    }

    var titolo = 'Elenco firma digitale' + (sez ? ' - ' + sez.titolo : '') +
        ' - esportato il ' + istanteExcel() + ' (' + list.length + ' servizi)';
    var blob = creaXlsxListaBlob('Firma digitale', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Firma_Digitale', 'Elenco firma digitale esportato');
}

// Esporta in Excel la pagina Scadenze delle deleghe rispettando i filtri
// attivi (tipo di scadenza e stato): righe e ordine sono quelli della
// tabella a video.
function exportScadenzeDelegheExcel() {
    var list = getScadenzeDelegheFiltrate();
    if (list.length === 0) {
        showToast('Nessuna scadenza delega da esportare', 'error');
        return;
    }

    var tipoSel = document.getElementById('filterDelegaScadenzaTipo');
    var statoSel = document.getElementById('filterDelegaScadenzaStato');
    var tipoFiltro = tipoSel ? tipoSel.value : 'tutte';
    var statoFiltro = statoSel ? statoSel.value : 'future';

    var etichetteTipo = {
        tutte: 'tutte le scadenze',
        delega_unica: 'Delega Unica',
        cassetto: 'Cassetto Fiscale',
        fatture: 'Fatture e Corrispettivi'
    };
    var etichetteStato = { future: 'Non scadute', scadute: 'Scadute', tutte: 'Tutte' };
    var suffissiTipo = {
        tutte: 'Tutte',
        delega_unica: 'Delega_Unica',
        cassetto: 'Cassetto_Fiscale',
        fatture: 'Fatture_e_Corrispettivi'
    };
    var etichettaTipo = etichetteTipo[tipoFiltro] || tipoFiltro;
    var etichettaStato = etichetteStato[statoFiltro] || statoFiltro;
    var suffissoTipo = suffissiTipo[tipoFiltro] || 'Tutte';
    var suffissoStato = statoFiltro === 'future'
        ? 'Non_Scadute'
        : (statoFiltro === 'scadute' ? 'Scadute' : 'Tutte');

    var COLONNE = ['Delegato', 'Tipo Scadenza', 'Data Scadenza', 'Giorni'];
    var LARGHEZZE = [40, 26, 16, 20];

    var righeDati = list.map(function(it) {
        var g = it.giorni;
        var giorniTxt = g > 0 ? 'tra ' + g + ' gg' : (g === 0 ? 'oggi' : Math.abs(g) + ' gg fa');
        return [
            { t: 's', s: S_TESTO, v: it.delegato },
            { t: 's', s: S_TESTO, v: it.tipoLabel },
            { t: 's', s: S_TESTO, v: formatDateExcel(it.data) },
            { t: 's', s: S_TESTO, v: giorniTxt }
        ];
    });

    var titolo = 'Scadenze deleghe (' + etichettaTipo + ', ' + etichettaStato.toLowerCase() + ') - esportate il ' + istanteExcel() + ' (' + list.length + ' scadenze)';
    var blob = creaXlsxListaBlob('Scadenze deleghe', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Scadenze_Deleghe_' + suffissoTipo + '_' + suffissoStato, 'Scadenze deleghe esportate');
}

// Esporta in Excel la pagina Scadenze dei contratti di locazione rispettando i
// filtri attivi (Scadenze di pagamento / Scadenze dei contratti e stato): il
// file riproduce la tabella a video, con le stesse righe e lo stesso ordine.
async function exportScadenzeExcel() {
    // Ridisegna la vista con i filtri correnti e usa le righe appena calcolate
    await renderScadenze();
    var vista = ultimaVistaScadenze;
    if (!vista || !vista.items || vista.items.length === 0) {
        showToast('Nessuna scadenza da esportare', 'error');
        return;
    }

    var isContratti = vista.tipo === 'contratti';
    var isScaduti = isContratti && vista.statoFiltro === 'scaduti';

    var etichettaStato = isContratti
        ? (isScaduti ? 'scaduti/chiusi' : 'non scaduti')
        : (vista.statoFiltro === 'archiviate' ? 'archiviate' : 'da pagare');
    var suffissoTipo = isContratti ? 'Contratti' : 'Pagamenti';
    var suffissoStato = isContratti
        ? (isScaduti ? 'Scaduti_Chiusi' : 'Non_Scaduti')
        : (vista.statoFiltro === 'archiviate' ? 'Archiviate' : 'Da_Pagare');

    var COLONNE;
    var LARGHEZZE;
    var righeDati;

    if (isContratti) {
        COLONNE = ['Locatore', 'Conduttore', isScaduti ? 'Esito' : 'Prossima Scadenza'];
        LARGHEZZE = [34, 34, 26];
        righeDati = vista.items.map(function(it) {
            var esito;
            if (it.chiuso) {
                esito = 'Chiuso il ' + formatDateExcel(it.dataChiusura);
            } else if (it.scaduto) {
                esito = 'Scaduto il ' + formatDateExcel(it.scadenza);
            } else {
                esito = formatDateExcel(it.scadenza);
            }
            return [
                { t: 's', s: S_TESTO, v: it.locLabel || '' },
                { t: 's', s: S_TESTO, v: it.condLabel || '' },
                { t: 's', s: S_TESTO, v: esito }
            ];
        });
    } else {
        COLONNE = ['Locatore', 'Conduttore', 'Prossima Scadenza', 'Stato', 'Canone'];
        LARGHEZZE = [30, 30, 18, 20, 50];
        righeDati = vista.items.map(function(it) {
            var stato;
            if (it.completata) {
                stato = 'Completata' + (it.dataCompletamento ? ' il ' + formatDateExcel(it.dataCompletamento) : '');
            } else if (it.scaduta) {
                stato = 'Scaduta';
            } else if (it.urg) {
                stato = it.urg.label + (it.urg.days > 0 ? ' (' + it.urg.days + ' gg)' : '');
            } else {
                stato = 'Da pagare';
            }
            return [
                { t: 's', s: S_TESTO, v: it.locLabel || '' },
                { t: 's', s: S_TESTO, v: it.condLabel || '' },
                { t: 's', s: S_TESTO, v: formatDateExcel(it.scadenza) },
                { t: 's', s: S_TESTO, v: stato },
                { t: 's', s: S_TESTO, v: it.canoneInfo || '' }
            ];
        });
    }

    var titolo = (isContratti ? 'Scadenze contratti' : 'Scadenze pagamenti') + ' (' + etichettaStato + ') - esportate il ' + istanteExcel() + ' (' + vista.items.length + ' righe)';
    var blob = creaXlsxListaBlob('Scadenze', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Scadenze_' + suffissoTipo + '_' + suffissoStato, 'Scadenze esportate');
}

// Esporta in Excel gli elenchi della pagina Generale: prima le righe di
// "Tutte le scadenze", poi quelle di "Promemoria fatti e senza scadenza",
// nello stesso ordine delle tabelle a video.
function exportGeneraleExcel() {
    var vista = ultimaVistaGenerale;
    var vistaPromemoria = ultimaVistaGeneralePromemoria;
    var righePromemoria = (vistaPromemoria && vistaPromemoria.righe) || [];
    if ((!vista || vista.items.length === 0) && righePromemoria.length === 0) {
        showToast('Nessuna scadenza da esportare', 'error');
        return;
    }

    var notaTxt = function(nota) {
        return (nota && String(nota).trim()) ? 'Sì' : 'No';
    };

    var COLONNE = ['Data', 'Tipo', 'Dettaglio', 'Stato', 'Note'];
    var LARGHEZZE = [16, 20, 50, 20, 10];

    var righeDati = (vista ? vista.items : []).map(function(it) {
        var g = it.giorni;
        var stato = g > 0 ? 'tra ' + g + ' gg' : 'oggi';
        return [
            { t: 's', s: S_TESTO, v: formatDateExcel(it.data) },
            { t: 's', s: S_TESTO, v: it.tipo },
            { t: 's', s: S_TESTO, v: it.dettaglio },
            { t: 's', s: S_TESTO, v: stato },
            { t: 's', s: S_TESTO, v: it.tipo === 'Promemoria' ? notaTxt(it.nota) : '-' }
        ];
    }).concat(righePromemoria.map(function(r) {
        return [
            { t: 's', s: S_TESTO, v: r.riga.data ? formatDateExcel(r.riga.data) : '-' },
            { t: 's', s: S_TESTO, v: 'Promemoria' },
            { t: 's', s: S_TESTO, v: r.riga.dettaglio },
            { t: 's', s: S_TESTO, v: r.stato === 'fatto' ? 'Fatto' : r.stato === 'scaduto' ? 'Scaduto' : 'Senza scadenza' },
            { t: 's', s: S_TESTO, v: notaTxt(r.riga.nota) }
        ];
    }));

    var titolo = 'Tutte le scadenze - esportate il ' + istanteExcel() + ' (' + righeDati.length + ' righe)';
    var blob = creaXlsxListaBlob('Scadenze', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Generale_Scadenze', 'Scadenze esportate');
}

function exportMarchiExcel() {
    var list = ordinaMarchiPerLista(appData.marchi);
    if (list.length === 0) {
        showToast('Nessun marchio da esportare', 'error');
        return;
    }

    var COLONNE = ['Numero Identificativo', 'Cognome', 'Nome', 'Ragione Sociale', 'Codice Fiscale', 'Data Scadenza', 'Note'];
    var LARGHEZZE = [18, 22, 22, 34, 20, 16, 50];

    var righeDati = list.map(function(m) {
        return [
            { t: 's', s: S_TESTO, v: m.numero_identificativo || '' },
            { t: 's', s: S_TESTO, v: m.cognome || '' },
            { t: 's', s: S_TESTO, v: m.nome || '' },
            { t: 's', s: S_TESTO, v: m.ragione_sociale || '' },
            { t: 's', s: S_TESTO, v: m.codice_fiscale || '' },
            { t: 's', s: S_TESTO, v: m.data_scadenza ? formatDateExcel(m.data_scadenza) : '' },
            { t: 's', s: S_TESTO, v: m.note || '' }
        ];
    });

    var titolo = 'Elenco marchi - esportato il ' + istanteExcel() + ' (' + list.length + ' marchi)';
    var blob = creaXlsxListaBlob('Marchi', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Marchi', 'Elenco marchi esportato');
}

// Esporta in Excel la pagina Scadenze dei marchi rispettando il filtro attivo
// (Non scadute / Scadute / Tutte): righe e ordine sono quelli della tabella
// a video, così il file contiene solo ciò che l'utente sta guardando.
function exportScadenzeMarchiExcel() {
    var list = getScadenzeMarchiFiltrate();
    if (list.length === 0) {
        showToast('Nessuna scadenza marchio da esportare', 'error');
        return;
    }

    var statoSel = document.getElementById('filterMarchioScadenzaStato');
    var statoFiltro = statoSel ? statoSel.value : 'future';
    var etichettaStato = statoFiltro === 'scadute'
        ? 'Scadute'
        : (statoFiltro === 'future' ? 'Non scadute' : 'Tutte');
    var suffissoFile = statoFiltro === 'scadute'
        ? 'Scadute'
        : (statoFiltro === 'future' ? 'Non_Scadute' : 'Tutte');

    var COLONNE = ['Numero Identificativo', 'Soggetto', 'Data Scadenza', 'Giorni'];
    var LARGHEZZE = [22, 40, 16, 20];

    var righeDati = list.map(function(it) {
        var g = it.giorni;
        var giorniTxt = g > 0 ? 'tra ' + g + ' gg' : (g === 0 ? 'oggi' : Math.abs(g) + ' gg fa');
        return [
            { t: 's', s: S_TESTO, v: it.numero },
            { t: 's', s: S_TESTO, v: it.soggetto },
            { t: 's', s: S_TESTO, v: formatDateExcel(it.data) },
            { t: 's', s: S_TESTO, v: giorniTxt }
        ];
    });

    var titolo = 'Scadenze marchi (' + etichettaStato.toLowerCase() + ') - esportate il ' + istanteExcel() + ' (' + list.length + ' scadenze)';
    var blob = creaXlsxListaBlob('Scadenze marchi', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Scadenze_Marchi_' + suffissoFile, 'Scadenze marchi esportate');
}

function exportPromemoriaExcel() {
    var list = ordinaPromemoriaPerLista(appData.promemoria);
    if (list.length === 0) {
        showToast('Nessun promemoria da esportare', 'error');
        return;
    }

    var COLONNE = ['Fatto', 'Descrizione', 'Scadenza', 'Note'];
    var LARGHEZZE = [10, 50, 16, 50];

    var righeDati = list.map(function(p) {
        return [
            { t: 's', s: S_TESTO, v: p.fatto ? 'Sì' : 'No' },
            { t: 's', s: S_TESTO, v: p.descrizione || '' },
            { t: 's', s: S_TESTO, v: p.data_scadenza ? formatDateExcel(p.data_scadenza) : '' },
            { t: 's', s: S_TESTO, v: p.note || '' }
        ];
    });

    var titolo = 'Elenco promemoria - esportato il ' + istanteExcel() + ' (' + list.length + ' promemoria)';
    var blob = creaXlsxListaBlob('Promemoria', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Promemoria', 'Elenco promemoria esportato');
}

function exportImmobiliExcel() {
    var list = ordinaImmobiliPerLista(dedupImmobili(appData.immobili));
    if (!list || list.length === 0) {
        showToast('Nessun immobile da esportare', 'error');
        return;
    }

    var COLONNE = ['Indirizzo', 'Città', 'Foglio', 'Particella', 'Sub'];
    var LARGHEZZE = [44, 24, 10, 12, 10];

    var righeDati = list.map(function(i) {
        return [
            { t: 's', s: S_TESTO, v: i.indirizzo || '' },
            { t: 's', s: S_TESTO, v: i.citta || '' },
            { t: 's', s: S_TESTO, v: i.foglio || '' },
            { t: 's', s: S_TESTO, v: i.particella || '' },
            { t: 's', s: S_TESTO, v: i.sub || '' }
        ];
    });

    var titolo = 'Elenco immobili - esportato il ' + istanteExcel() + ' (' + list.length + ' immobili)';
    var blob = creaXlsxListaBlob('Immobili', titolo, COLONNE, LARGHEZZE, righeDati, null);
    scaricaXlsx(blob, 'Gestione_Contratti_Immobili', 'Elenco immobili esportato');
}

// --- Urgenza scadenze (usata dalla pagina Scadenze, non dalle notifiche) ---
// Anticipo fisso: 7 giorni prima della prossima scadenza
function getScadenzaUrgenza(s) {
    if (isScadenzaArchiviata(s)) return null;
    if (!s.prossima_scadenza) return null;
    var c = getContrattoById(s.contratto_id);
    if (!c) return null;
    var canone = getCanonePerScadenza(c.id, s.data_decorrenza);
    if (!canone || !canone.tassazione_cedolare_secca) return null;
    var gg = daysUntil(s.prossima_scadenza);
    if (gg <= 0) return { type: 'scaduta', label: 'Scaduta', days: gg };
    if (gg <= 7) return { type: 'in-scadenza', label: 'In scadenza', days: gg };
    return null;
}

// --- Notifiche: fasce dei promemoria ---
// I promemoria seguono quattro fasce: 30 giorni prima, 15 giorni prima,
// 10 giorni prima e ultimi 7 giorni (ogni giorno da 7 a 1).
// notifPhaseForDays restituisce la fascia
// corrente in base ai giorni mancanti. La fascia è usata come identità del
// promemoria (lettura ed eliminazione separate per fascia): così segnare
// come letta la fascia dei 30 giorni NON cancella quelle dei 15, dei 10 e
// degli ultimi 7, che arrivano comunque. Se un contratto viene creato quando una
// fascia è già iniziata (es. a 27 giorni), il promemoria di quella fascia
// NON viene saltato: compare subito e poi arrivano regolarmente le fasce
// successive.
function notifPhaseForDays(gg) {
    if (gg <= 7) return '7';
    if (gg <= 10) return '10';
    if (gg <= 15) return '15';
    if (gg <= 30) return '30';
    return null;
}

// --- Notifiche: scadenze di pagamento ---
// I promemoria seguono le quattro fasce (30 gg, 15 gg, 10 gg, ultimi 7 gg). La fascia
// corrente è sempre attiva: se la scadenza è stata inserita dopo l'inizio
// della fascia, il promemoria viene comunque mostrato (recupero). A scadenza
// avvenuta non vengono più inviate notifiche, TRANNE se il contratto ha una
// data di chiusura: la scadenza continua a essere notificata (anche dopo la
// sua data) fino alla data di chiusura del contratto. I contratti invece si
// fermano appena viene inserita la data di chiusura.
// La data di riferimento NON è quella memorizzata nel database ma quella
// MOSTRATA nella lista Scadenze (colonna "Prossima Scadenza", cioè il giorno
// prima: vedi getScadenzaDataMostrata), così i giorni mancanti nelle
// notifiche coincidono con la data che l'utente legge in lista.
function getScadenzaNotifica(s) {
    if (isScadenzaArchiviata(s)) return null;
    var refDate = getScadenzaDataMostrata(s);
    if (!refDate) return null;
    var c = getContrattoById(s.contratto_id);
    if (!c) return null;
    // Nessun versamento da effettuare nei periodi a cedolare secca
    if (isScadenzaCedolare(s)) return null;
    // Chiusura già passata: oltre il termine non si notifica più
    if (c.data_chiusura && daysUntil(c.data_chiusura) < 0) return null;
    var gg = daysUntil(refDate);
    // Entro 30 giorni: sempre attiva la fascia corrente (recupero incluso)
    if (gg >= 1 && gg <= 30) return { days: gg, phase: notifPhaseForDays(gg) };
    // Differenza dai contratti: con una data di chiusura la scadenza di
    // pagamento continua a essere notificata fino alla chiusura del
    // contratto, anche dopo la sua data.
    if (c.data_chiusura && gg <= 0) return { days: gg, phase: notifPhaseForDays(gg) };
    return null;                              // oltre la scadenza: stop
}

// --- Notifiche: contratti in scadenza ---
// Vale la stessa logica delle scadenze di pagamento: fasce a 30 gg, 15 gg,
// 10 gg e ultimi 7 giorni, con la fascia corrente sempre attiva (quindi recuperata
// anche se il contratto è stato creato dopo l'inizio della fascia). La data
// di riferimento è la scadenza del contratto (o la scadenza rinnovo, se
// presente). A scadenza avvenuta, o con una data di chiusura inserita, non
// viene inviata nessuna notifica.
function getContrattoNotifica(c) {
    if (c.data_chiusura) return null;
    var refDate = getContrattoScadenzaEffettiva(c);
    if (!refDate) return null;
    var gg = daysUntil(refDate);
    if (gg <= 0) return null;            // scaduto o scade oggi: nessuna notifica
    if (gg <= 30) return { days: gg, phase: notifPhaseForDays(gg) };
    return null;                         // più di 30 giorni: nessuna fascia attiva
}

// --- Notifiche storiche dei contratti ---
// Quando la data di scadenza di un contratto viene MODIFICATA mentre una
// sua notifica è visibile nella campanella, la notifica NON viene
// sostituita dalla nuova: viene congelata in questo archivio locale
// (localStorage 'notifStoriche') con il testo e la data originali, e per
// la NUOVA data arriva una notifica separata e non letta. La voce storica
// resta visibile accanto a quella nuova finché il contratto è ancora in
// corso (non chiuso, non scaduto) e la sua data di riferimento non è
// passata; quando il pannello viene chiuso la voce, come tutte le altre,
// viene eliminata in automatico e non viene più riproposta (non
// rappresenta un appuntamento del calendario ma una notifica già arrivata).
//
// Struttura: notifStoriche = { '<chiave notifica>': { '<data di
// riferimento>': { txt, meta, icon, cls, dismissed } } }
function getNotifStoriche() {
    try { return JSON.parse(localStorage.getItem('notifStoriche') || '{}'); }
    catch (e) { return {}; }
}
function saveNotifStoriche(store) {
    localStorage.setItem('notifStoriche', JSON.stringify(store));
}

// Costruisce la voce della campanella per un contratto in scadenza, come
// verrebbe mostrata OGGI (stessa logica del render delle notifiche).
// Restituisce null se oggi nessuna notifica è prevista per il contratto.
function buildContrattoNotifItem(c) {
    var n = getContrattoNotifica(c);
    if (!n) return null;
    var refDate = getContrattoScadenzaEffettiva(c);
    var gg = n.days;
    // Il testo mostra l'etichetta della fascia (30, 15 o 10) invece dei giorni
    // reali rimanenti, così resta riconoscibile come promemoria dei 30/15/10
    // giorni; negli ultimi 7 giorni si mantiene il conto alla rovescia vero.
    var quando;
    if (n.phase === '30') quando = 'Tra 30 giorni';
    else if (n.phase === '15') quando = 'Tra 15 giorni';
    else if (n.phase === '10') quando = 'Tra 10 giorni';
    else quando = gg === 1 ? 'Domani' : 'Tra ' + gg + ' giorni';
    return {
        key: 'contratto_' + c.id,
        date: refDate,
        phase: n.phase,
        icon: 'fa-file-contract',
        cls: 'info',
        // Nelle notifiche i nomi sono ordinati COGNOME + NOME
        txt: quando + ' scade il contratto tra ' +
             getLocatoriCognomeNomeLabel(c.id) + ' e ' +
             getConduttoriCognomeNomeLabel(c.id) +
             ' (' + formatDate(refDate) + ')',
        meta: 'Contratto ' + c.identificativo
    };
}

// Congela la notifica attualmente visibile di un contratto (se oggi ce
// n'è una) prima che la modifica della data di scadenza la faccia
// sparire. La voce storica viene salvata solo se la notifica non era già
// stata vista: se era già stata eliminata (pannello chiuso dopo averla
// letta) non viene riesumata.
function conservaNotificaContrattoVisibile(c) {
    var it = buildContrattoNotifItem(c);
    if (!it) return;               // nessuna notifica visibile oggi: nulla da conservare
    var store = getNotifStoriche();
    var perContratto = store[it.key] || {};
    if (isNotificationDismissed(it.key, it.date, it.phase)) {
        // Già vista ed eliminata: resta eliminata anche per la data di
        // riferimento originale (niente riesumazioni).
        delete perContratto[it.date];
    } else {
        perContratto[it.date] = {
            txt: it.txt,
            meta: it.meta,
            icon: it.icon,
            cls: it.cls,
            dismissed: false
        };
    }
    store[it.key] = perContratto;
    saveNotifStoriche(store);
}

// --- Annuncio nuove notifiche ---
// Ogni render confronta le notifiche mostrate con quelle del render
// precedente: una notifica NUOVA (chiave mai vista in questa sessione)
// oppure con data di riferimento CAMBIATA (es. scadenza del contratto
// modificata) viene annunciata con un toast e con una pulsazione del
// badge della campanella. Il primo render della sessione fa solo lo
// snapshot: all'apertura della pagina non vengono annunciati arrivi
// "vecchi", ma solo le novità che capitano da quel momento in poi.
var notifSnapshotReady = false;
var lastRenderedNotifs = {};
// Notifiche attualmente presentate nel pannello: sono quelle che vengono
// eliminate in automatico alla chiusura del pannello (eliminaNotificheMostrate).
var notifMostrate = [];

// Identità del promemoria usata per confrontare i render: data di riferimento
// + fascia. Così un passaggio di fascia (es. dai 30 ai 15 giorni) è rilevato
// come nuovo arrivo (toast + pulsazione del badge).
function notifToken(it) { return (it.date || '') + '#' + (it.phase || ''); }

function announceNotificationArrivals(arrivals) {
    arrivals.forEach(function(it) {
        // Toast più lungo (8 secondi): il messaggio contiene il contratto,
        // i giorni mancanti e la data, e va letto con calma
        showToast('Nuova notifica · ' + it.txt, 'info', 8000);
    });
    var badgeEl = document.getElementById('notifBadge');
    if (badgeEl) {
        // Riavvio l'animazione anche se la classe era già presente
        badgeEl.classList.remove('notif-pulse');
        void badgeEl.offsetWidth;
        badgeEl.classList.add('notif-pulse');
    }
}

// Notifiche delle scadenze delle deleghe: promemoria 20 giorni prima di
// ogni data impostata (Delega Unica, Cassetto Fiscale, Fatture e
// Corrispettivi). Come per i contratti la fascia resta attiva fino alla
// scadenza, anche se la delega è stata inserita quando la fascia era già
// iniziata.
function buildDelegaNotifItems() {
    var TIPI = [
        { campo: 'data_scadenza_delega_unica', label: 'Delega Unica' },
        { campo: 'data_scadenza_cassetto_fiscale', label: 'Cassetto Fiscale' },
        { campo: 'data_scadenza_fatture_corrispettivi', label: 'Fatture e Corrispettivi' }
    ];
    var items = [];
    // La fase include il giorno corrente: la notifica è considerata nuova ogni
    // giorno (e l'eliminazione alla chiusura del pannello vale solo per oggi),
    // così il promemoria torna ogni giorno fino alla scadenza.
    var oggiNotif = toLocalDateStr(new Date());
    (appData.deleghe || []).forEach(function(d) {
        TIPI.forEach(function(t) {
            var data = d[t.campo];
            if (!data) return;
            var giorni = daysUntil(data);
            if (giorni <= 0 || giorni > 20) return;
            var quando = giorni === 1 ? 'domani' : ('fra ' + giorni + ' giorni');
            items.push({
                key: 'delega_' + d.id + '_' + t.campo,
                date: String(data).slice(0, 10),
                phase: '20-' + oggiNotif,
                icon: 'fa-file-signature',
                // Ultima settimana: notifica in rosso, altrimenti arancione
                cls: giorni <= 7 ? 'danger' : 'warning',
                txt: 'Scadenza ' + t.label + ' della delega di ' + getDelegaLabel(d) + ' ' + quando,
                meta: 'Deleghe · ' + formatDate(data)
            });
        });
    });
    return items;
}

// Notifiche delle scadenze dei marchi: la data di scadenza viene ricordata
// una volta al mese a partire dai 12 mesi precedenti, poi a 15 giorni, a 10
// giorni e infine ogni giorno nei 7 giorni precedenti la scadenza. Il giorno
// stesso della scadenza NON viene notificato. La fase mensile contiene il mese
// corrente: chiudendo il pannello il promemoria sparisce per quel mese e
// ricompare il mese successivo. Le fasce 15 e 10 valgono per l'intera fascia
// (11-15 e 8-10 giorni), mentre nei 7 giorni precedenti la fase contiene il
// giorno corrente, quindi il promemoria torna ogni giorno.
function buildMarchioNotifItems() {
    var items = [];
    var oggiKey = toLocalDateStr(new Date());
    var meseKey = oggiKey.slice(0, 7);
    (appData.marchi || []).forEach(function(m) {
        if (!m.data_scadenza) return;
        var data = String(m.data_scadenza).slice(0, 10);
        var giorni = daysUntil(data);
        if (giorni <= 0) return;            // scaduto o scade oggi: nessun promemoria
        var phase;
        if (giorni <= 7) phase = '7-' + oggiKey;       // ogni giorno
        else if (giorni <= 10) phase = '10';
        else if (giorni <= 15) phase = '15';
        else if (giorni <= 365) phase = '12m-' + meseKey; // una volta al mese
        else return;                        // più di 12 mesi: nessun promemoria
        var quando;
        if (phase === '15') quando = 'fra 15 giorni';
        else if (phase === '10') quando = 'fra 10 giorni';
        else quando = giorni === 1 ? 'domani' : 'fra ' + giorni + ' giorni';
        items.push({
            key: 'marchio_' + m.id,
            date: data,
            phase: phase,
            icon: 'fa-registered',
            cls: giorni <= 7 ? 'danger' : (giorni <= 15 ? 'warning' : 'info'),
            txt: 'Scadenza del marchio ' + getMarchioLabel(m) + ' ' + quando,
            meta: 'Marchi · ' + formatDate(data)
        });
    });
    return items;
}

// Notifiche delle scadenze dei promemoria: un avviso a 30 giorni, uno a 20 e
// uno a 15, poi ogni giorno negli ultimi 10 giorni (escluso il giorno della
// scadenza). I promemoria già fatti o senza data non generano notifiche.
// Le fasce 30/20/15 hanno un'identità fissa, quindi chiudendo il pannello
// l'avviso non torna fino alla fascia successiva; la fascia quotidiana
// contiene il giorno corrente e torna ogni giorno.
function buildPromemoriaNotifItems() {
    var items = [];
    var oggiKey = toLocalDateStr(new Date());
    (appData.promemoria || []).forEach(function(p) {
        if (p.fatto || !p.data_scadenza) return;
        var data = String(p.data_scadenza).slice(0, 10);
        var giorni = daysUntil(data);
        if (giorni <= 0) return;             // scaduto o scade oggi: stop
        var phase;
        if (giorni <= 10) phase = '10-' + oggiKey;       // ogni giorno
        else if (giorni <= 15) phase = '15';
        else if (giorni <= 20) phase = '20';
        else if (giorni <= 30) phase = '30';
        else return;                        // più di 30 giorni: nessun avviso
        var quando;
        if (phase === '30') quando = 'fra 30 giorni';
        else if (phase === '20') quando = 'fra 20 giorni';
        else if (phase === '15') quando = 'fra 15 giorni';
        else quando = giorni === 1 ? 'domani' : 'fra ' + giorni + ' giorni';
        items.push({
            key: 'promemoria_' + p.id,
            date: data,
            phase: phase,
            icon: 'fa-thumbtack',
            cls: giorni <= 10 ? 'danger' : (giorni <= 20 ? 'warning' : 'info'),
            txt: 'Scadenza del promemoria ' + (p.descrizione || 'senza descrizione') + ' ' + quando,
            meta: 'Promemoria · ' + formatDate(data)
        });
    });
    return items;
}

// Notifiche delle scadenze delle verifiche antiriciclaggio: un avviso a 30
// giorni, uno a 20 e uno a 15, poi ogni giorno negli ultimi 10 giorni prima
// della Data scadenza mostrata nella pagina Scadenze antiriciclaggio (Data
// prossima verifica). Le verifiche finite nell'Archivio non generano avvisi.
// Il giorno della scadenza non viene notificato. Le fasce 30/20/15 hanno
// un'identità fissa, quindi chiudendo il pannello l'avviso non torna fino alla
// fascia successiva; la fascia quotidiana contiene il giorno corrente e torna
// ogni giorno.
function buildVerificaScadenzaNotifItems() {
    var items = [];
    var oggiKey = toLocalDateStr(new Date());
    (appData.verifiche || []).forEach(function(v) {
        if (isVerificaInArchivio(v)) return;
        var data = getVerificaDataScadenza(v);
        if (!data) return;
        var giorni = daysUntil(data);
        if (giorni <= 0) return;             // scaduta o scade oggi: stop
        var phase;
        if (giorni <= 10) phase = '10-' + oggiKey;       // ogni giorno
        else if (giorni <= 15) phase = '15';
        else if (giorni <= 20) phase = '20';
        else if (giorni <= 30) phase = '30';
        else return;                        // più di 30 giorni: nessun avviso
        var quando;
        if (phase === '30') quando = 'fra 30 giorni';
        else if (phase === '20') quando = 'fra 20 giorni';
        else if (phase === '15') quando = 'fra 15 giorni';
        else quando = giorni === 1 ? 'domani' : 'fra ' + giorni + ' giorni';
        items.push({
            key: 'verifica_' + v.id,
            date: data,
            phase: phase,
            icon: 'fa-user-shield',
            cls: giorni <= 10 ? 'danger' : (giorni <= 20 ? 'warning' : 'info'),
            txt: 'Scadenza antiriciclaggio di ' + getVerificaLabel(v) + ' ' + quando,
            meta: 'Antiriciclaggio · Verifica · ' + formatDate(data)
        });
    });
    return items;
}

function renderNotifications() {
    var items = [];

    // Promemoria delle scadenze delle deleghe (20 giorni prima)
    buildDelegaNotifItems().forEach(function(it) { items.push(it); });

    // Promemoria delle scadenze dei marchi (12 mesi prima una volta al mese,
    // poi 15 giorni prima, 10 giorni prima e ogni giorno nei 7 giorni
    // precedenti; il giorno della scadenza non viene notificato).
    buildMarchioNotifItems().forEach(function(it) { items.push(it); });

    // Promemoria delle scadenze dei promemoria (30, 20, 15 giorni e ogni
    // giorno negli ultimi 10).
    buildPromemoriaNotifItems().forEach(function(it) { items.push(it); });

    // Scadenze delle verifiche antiriciclaggio (30, 20, 15 giorni e ogni
    // giorno negli ultimi 10 giorni prima della Data scadenza).
    buildVerificaScadenzaNotifItems().forEach(function(it) { items.push(it); });

    // Scadenze di pagamento: stesse fasce dei contratti (30 gg, 15 gg, 10 gg
    // e ultimi 7 giorni). La data di riferimento è quella MOSTRATA nella lista
    // Scadenze (colonna "Prossima Scadenza" = giorno prima della scadenza
    // del database: vedi getScadenzaDataMostrata), quindi i giorni mancanti
    // e la data scritta nella notifica sono quelli letti in lista. La fascia
    // corrente è sempre mostrata, anche se la
    // scadenza è stata inserita quando la fascia era già iniziata (recupero).
    // Con una data di chiusura la scadenza continua a essere notificata,
    // anche dopo la sua data, fino alla chiusura del contratto.
    appData.scadenze.forEach(function(s) {
        var n = getScadenzaNotifica(s);
        if (!n) return;
        var c = getContrattoById(s.contratto_id);
        var cod = c ? c.identificativo : 'Contratto #' + s.contratto_id;
        // Data di riferimento della notifica: quella mostrata nella colonna
        // "Prossima Scadenza" della lista (giorno prima del calcolo del
        // database), così la notifica e la lista parlano della stessa data.
        var refDate = getScadenzaDataMostrata(s);
        var gg = n.days;
        // Come nelle notifiche dei contratti, la scadenza di pagamento indica
        // anche le parti, con COGNOME prima del NOME.
        // Il testo usa l'etichetta della fascia (30, 15 o 10), non i giorni reali
        // rimanenti: entrando nella fascia dei 30 gg il messaggio dice sempre
        // "30 giorni" (non 28, 27, ...), e cosi' per i 15 e i 10. Negli ultimi 7
        // giorni resta invece il conto alla rovescia vero (domani, fra N gg).
        var quando;
        if (n.phase === '30') quando = 'fra 30 giorni';
        else if (n.phase === '15') quando = 'fra 15 giorni';
        else if (n.phase === '10') quando = 'fra 10 giorni';
        else if (gg > 1) quando = 'fra ' + gg + ' giorni';
        else if (gg === 1) quando = 'domani';
        else if (gg === 0) quando = 'oggi';
        else quando = 'da ' + (-gg) + ' giorni';
        var parti = c ? ' tra ' + getLocatoriCognomeNomeLabel(c.id) + ' e ' +
                             getConduttoriCognomeNomeLabel(c.id) : '';
        var txt = 'Scadenza di pagamento ' + quando + parti;
        items.push({
            key: 'scadenza_' + s.id,
            date: refDate,
            phase: n.phase,
            icon: gg > 0 ? 'fa-hourglass-half' : 'fa-exclamation-circle',
            cls: gg > 0 ? 'warning' : 'danger',
            txt: txt,
            meta: cod + ' · ' + formatDate(refDate) + ' · ' + formatCurrency(s.importo)
        });
    });

    // Contratti in scadenza: stesse fasce (30 gg, 15 gg, 10 gg, ultimi 7 giorni),
    // con la fascia corrente sempre attiva (recuperata se il contratto è
    // stato creato tardi).
    appData.contratti.forEach(function(c) {
        var it = buildContrattoNotifItem(c);
        if (it) items.push(it);
    });

    // Notifiche storiche (scadenza modificata mentre la notifica era
    // visibile): restano nella campanella accanto alla notifica per la
    // NUOVA data, con il testo e la data originali. Restano finché il
    // contratto è ancora in corso; le voci già viste (eliminate chiudendo il
    // pannello), quelle con la data di riferimento passata o che coincidono
    // con la scadenza attuale (es. data riportata al valore originale) non
    // vengono mostrate e vengono rimosse dall'archivio.
    var oggiNotif = toLocalDateStr(new Date());
    var storicoStore = getNotifStoriche();
    var storicoModificato = false;
    appData.contratti.forEach(function(c) {
        var key = 'contratto_' + c.id;
        var perContratto = storicoStore[key];
        if (!perContratto) return;
        var scadEff = getContrattoScadenzaEffettiva(c);
        // Contratto chiuso o scaduto: le notifiche del contratto si
        // fermano (stessa regola delle notifiche normali) e con esse
        // anche le voci storiche.
        if (c.data_chiusura || !scadEff || daysUntil(scadEff) <= 0) {
            delete storicoStore[key];
            storicoModificato = true;
            return;
        }
        Object.keys(perContratto).forEach(function(refDate) {
            var g = perContratto[refDate];
            if (!g) return;
            if (g.dismissed) return;
            if (refDate <= oggiNotif || refDate === scadEff) {
                delete perContratto[refDate];
                storicoModificato = true;
                return;
            }
            items.push({
                key: key,
                date: refDate,
                icon: g.icon || 'fa-file-contract',
                cls: g.cls || 'info',
                txt: g.txt,
                meta: g.meta,
                // Marca le voci storiche: nessun annuncio "Nuova notifica"
                // al loro arrivo
                storico: true
            });
        });
        if (Object.keys(perContratto).length === 0) {
            delete storicoStore[key];
            storicoModificato = true;
        }
    });
    if (storicoModificato) saveNotifStoriche(storicoStore);

    // Le notifiche restano nel pannello finché l'utente non lo CHIUDE: un
    // refresh, una navigazione o un riavvio del programma NON le fanno
    // sparire (vengono ricostruite ogni volta), ma alla chiusura del pannello
    // vengono eliminate in automatico. L'eliminazione riguarda SOLO la data di
    // riferimento corrente: se la scadenza cambia, la notifica per la nuova
    // data arriva regolarmente.
    var daMostrare = [];
    items.forEach(function(it) {
        // Le voci storiche hanno uno stato di eliminazione proprio
        // (campo 'dismissed' nell'archivio), già filtrato sopra.
        if (!it.storico && isNotificationDismissed(it.key, it.date, it.phase)) return false;
        daMostrare.push(it);
    });

    // Non esiste più lo stato "letta ma ancora visibile": nel pannello le
    // notifiche restano tutte da vedere fino alla chiusura, quando vengono
    // eliminate (i vecchi segni di lettura 'notifSeen_' vengono ripuliti
    // all'avvio e non contano più).

    // Rilevamento nuove notifiche rispetto al render precedente
    var arrivals = [];
    if (!notifSnapshotReady) {
        daMostrare.forEach(function(it) { if (!it.storico) lastRenderedNotifs[it.key] = notifToken(it); });
        notifSnapshotReady = true;
    } else {
        var chiaviCorrenti = {};
        daMostrare.forEach(function(it) {
            chiaviCorrenti[it.key] = true;
            // Le voci storiche sono notifiche già arrivate: conservate,
            // mai annunciate come nuove né confrontate col render passato.
            if (it.storico) return;
            var dataPrec = lastRenderedNotifs[it.key];
            var dataNuova = notifToken(it);
            // Arrivo: chiave mai vista oppure data di riferimento/fascia cambiata
            if (dataPrec === undefined || dataPrec !== dataNuova) arrivals.push(it);
            lastRenderedNotifs[it.key] = dataNuova;
        });
        // Dimentica le chiavi che non sono più mostrate (es. eliminate)
        Object.keys(lastRenderedNotifs).forEach(function(k) {
            if (!chiaviCorrenti[k]) delete lastRenderedNotifs[k];
        });
    }

    daMostrare.sort(function(a, b) { return (a.date || '').localeCompare(b.date || ''); });
    // Fotografia delle notifiche mostrate: è questa lista che viene eliminata
    // quando l'utente chiude il pannello.
    notifMostrate = daMostrare;

    var badge = document.getElementById('notifBadge');
    var list = document.getElementById('notifList');
    // Il badge conta le notifiche presenti nel pannello: sono tutte da vedere
    // finché l'utente non chiude il pannello (e vengono eliminate).
    badge.textContent = daMostrare.length > 0 ? daMostrare.length : '';
    // Toast + pulsazione del badge DOPO aver aggiornato il suo contenuto:
    // quando le notifiche arrivano il pallino e' appena comparso (prima era
    // display:none) e un elemento nascosto non animerebbe.
    if (arrivals.length > 0) announceNotificationArrivals(arrivals);
    if (daMostrare.length === 0) {
        list.innerHTML = '<div class="notif-item"><div class="notif-content"><p>Nessuna notifica</p></div></div>';
        return;
    }
    list.innerHTML = daMostrare.map(function(it) {
        // Nessun pulsante di azione: le notifiche si eliminano da sole alla
        // chiusura del pannello, quindi sono tutte "da vedere".
        return '<div class="notif-item unread">' +
            '<div class="notif-icon ' + it.cls + '"><i class="fas ' + it.icon + '"></i></div>' +
            '<div class="notif-content"><p>' + it.txt + '</p>' +
            '<div class="notif-time">' + it.meta + '</div></div></div>';
    }).join('');
}

// --- Eliminazione automatica alla chiusura del pannello ---
// Le notifiche mostrate nel pannello vengono eliminate quando l'utente lo
// chiude: non c'è nessun pulsante da premere. L'eliminazione resta legata
// alla DATA DI RIFERIMENTO della notifica (la scadenza a cui si riferiva e la
// fascia del promemoria): se la data cambia (es. nuova scadenza del contratto)
// la notifica per la nuova data arriva regolarmente, altrimenti la notifica
// non viene più riproposta.
function eliminaNotificheMostrate() {
    if (!notifMostrate.length) return;
    var store = getNotifStoriche();
    var storicoModificato = false;
    notifMostrate.forEach(function(it) {
        if (it.storico) {
            // Voce storica (scadenza di un contratto modificata mentre la
            // notifica era visibile): resta nell'archivio locale marcata come
            // già vista, così non viene più mostrata.
            var perContratto = store[it.key];
            if (perContratto && perContratto[it.date]) {
                perContratto[it.date].dismissed = true;
                storicoModificato = true;
            }
            return;
        }
        localStorage.removeItem('notifSeen_' + it.key);
        localStorage.setItem('notifDismissed_' + it.key, (it.date || '1') + '|' + (it.phase || ''));
    });
    if (storicoModificato) saveNotifStoriche(store);
    // Le notifiche eliminate escono subito dal pannello e dal badge: al
    // prossimo render (e alla prossima apertura) non ci sono più.
    notifMostrate = [];
    renderNotifications();
}

// True se la notifica è già stata eliminata (automaticamente alla chiusura
// del pannello). L'eliminazione vale per quella specifica data di riferimento
// E per la fascia: aver visto il promemoria dei 30 giorni non cancella quelli
// dei 15, dei 10 e degli ultimi 7 giorni. Con una scadenza diversa la notifica non è
// eliminata e ricompare.
function isNotificationDismissed(key, deadline, phase) {
    var v = localStorage.getItem('notifDismissed_' + key);
    if (!v) return false;
    // Vecchio formato '1' (senza data): per sicurezza vale come eliminata
    // per qualunque data (i flag vecchi vengono comunque ripuliti all'avvio)
    if (v === '1') return true;
    var parts = v.split('|');
    // Vecchio formato (solo data, senza fascia): vale per tutte le fasce di
    // quella scadenza (eliminazione fatta prima delle fasce).
    if (parts.length < 2) return parts[0] === (deadline || '1');
    if (parts[0] !== deadline) return false;
    return parts[1] === (phase || '');
}

// --- Bottone Completa: apre una finestra per inserire la data di completamento ---
function scadenzaDoneBtn(s) {
    var isDone = isScadenzaCompletata(s);
    if (isDone) {
        return '<span class="status-badge attivo"><i class="fas fa-check"></i> ' + (s.data_completamento ? formatDate(s.data_completamento) : 'Completata') + '</span>';
    }
    return '<button class="btn btn-sm btn-success scadenza-completa-btn"' +
        ' data-action="complete-scadenza" data-id="' + s.id + '" title="Inserisci data di completamento"><i class="fas fa-check"></i> Completa</button>';
}

// --- Bottone Modello F24: genera il PDF del versamento ---
function scadenzaF24Btn(s) {
    var isDone = isScadenzaCompletata(s);
    return '<button class="btn btn-sm btn-outline scadenza-f24-btn"' +
        (isDone ? ' disabled' : '') +
        ' data-action="generate-f24" data-id="' + s.id + '" title="' + (isDone ? 'Scadenza già completata' : 'Genera PDF Modello F24') + '"><i class="fas fa-file-alt"></i> Modello F24</button>';
}

// --- Bottone Ripristina: riporta una scadenza archiviata tra quelle da pagare ---
// Visibile sia per le completate manualmente sia per le scadute archiviate in
// automatico: una scadenza scaduta può essere ripristinata per essere pagata.
function scadenzaRestoreBtn(s) {
    if (!isScadenzaArchiviata(s)) return '';
    return '<button class="btn btn-sm btn-outline scadenza-restore-btn"' +
        ' data-action="restore-scadenza" data-id="' + s.id + '" title="Ripristina la scadenza tra quelle da pagare"><i class="fas fa-undo"></i> Ripristina</button>';
}

// Ripristina una scadenza archiviata (completata per sbaglio oppure scaduta e
// ancora da saldare): torna 'in-attesa' senza data di completamento, quindi
// ricompare nella lista "Da pagare" per poter essere pagata. Le scadenze
// successive restano invariate: ognuna rappresenta il proprio versamento.
async function ripristinaScadenza(id) {
    var s = appData.scadenze.find(function(x) { return x.id === id; });
    if (!s) return;
    if (!isScadenzaArchiviata(s)) {
        showToast('Questa scadenza non è archiviata', 'error');
        return;
    }

    var { error } = await db.from('scadenze').update({ stato: 'in-attesa', data_completamento: null }).eq('id', id);
    if (error) {
        console.error('Errore ripristino scadenza:', error);
        showToast('Errore ripristino scadenza', 'error');
        return;
    }
    s.stato = 'in-attesa';
    s.data_completamento = null;

    closeModal();
    renderScadenze();
    renderNotifications();
    showToast('Scadenza ripristinata tra quelle da pagare', 'success');
}

// Completa la scadenza salvando la data di completamento scelta dall'utente.
// Al completamento genera automaticamente la scadenza successiva: la nuova
// decorrenza è la decorrenza della scadenza appena completata + 1 anno
// (stesso giorno/mese), così il ritmo annuale dei versamenti resta ancorato
// alla decorrenza del contratto anche quando l'utente paga in anticipo o in
// ritardo. La generazione si ferma quando la nuova decorrenza supera il
// termine del contratto: la data di chiusura se presente, altrimenti la data
// di scadenza (o la data di rinnovo, se impostata).
async function salvaCompletamentoScadenza(id) {
    var s = appData.scadenze.find(function(x) { return x.id === id; });
    if (!s) return;
    var data = document.getElementById('scadDataCompletamento').value;
    if (!data) {
        showToast('Inserisci la data di completamento', 'error');
        return;
    }
    var { error } = await db.from('scadenze').update({ stato: 'completata', data_completamento: data }).eq('id', id);
    if (error) {
        console.error('Errore aggiornamento scadenza:', error);
        showToast('Errore aggiornamento stato', 'error');
        return;
    }
    s.stato = 'completata';
    s.data_completamento = data;

    // --- Creazione automatica della scadenza successiva ---
    var nextDeco = s.data_decorrenza ? addYearsToDateStr(s.data_decorrenza, 1) : null;
    var nextScad = null;
    if (nextDeco) {
        var c = getContrattoById(s.contratto_id);
        // Termine di riferimento: la data di chiusura se presente, altrimenti
        // la data di scadenza del contratto (o la data di rinnovo, se impostata).
        var limite = c ? (c.data_chiusura || getContrattoScadenzaEffettiva(c)) : null;
        var giaInAttesa = appData.scadenze.some(function(x) {
            return x.contratto_id === s.contratto_id && x.stato === 'in-attesa';
        });
        var canone = c ? getCanonePerScadenza(c.id, nextDeco) : null;
        // Con la cedolare secca sul canone del periodo successivo non c'è
        // versamento: la scadenza non viene creata. La DATA della prossima
        // scadenza può invece cadere in un periodo a cedolare: l'imposta
        // dell'annualità va comunque versata entro +1 anno +30 giorni.
        // Come nella generazione delle scadenze, la scadenza successiva si
        // crea solo se il suo pagamento (decorrenza + 1 anno + 30 giorni)
        // cade entro il termine del contratto.
        var nextPagamento = addDaysToDateStr(addYearsToDateStr(nextDeco, 1), 30);
        var valida = c && !giaInAttesa && !(canone && canone.tassazione_cedolare_secca) &&
                     (!limite || (nextPagamento && nextPagamento <= limite));
        if (valida) {
            var { data: insScad, error: errScad } = await db.from('scadenze').insert({
                contratto_id: c.id,
                data_decorrenza: nextDeco,
                importo: canone ? (parseFloat(canone.importo) || 0) : (parseFloat(s.importo) || 0),
                stato: 'in-attesa'
            }).select();
            if (errScad) {
                console.error('Errore creazione scadenza successiva:', errScad);
                showToast('Scadenza completata, ma errore nella creazione della prossima scadenza', 'error');
            } else if (insScad) {
                appData.scadenze = appData.scadenze.concat(insScad);
                nextScad = insScad[0];
            }
        }
    }

    closeModal();
    showToast('Scadenza completata per il ' + formatDate(data) +
        (nextScad && nextScad.prossima_scadenza ? ' · Prossima scadenza: ' + formatDate(nextScad.prossima_scadenza) : ''), 'success');
    renderScadenze();
    renderNotifications();
}

// --- Generazione PDF Modello F24 ---
function getCanonePerScadenza(contrattoId, dataDecorrenza) {
    var canoni = getCanoniByContratto(contrattoId);
    if (canoni.length === 0) return null;
    if (dataDecorrenza) {
        var match = canoni.find(function(ca) {
            return (!ca.data_inizio || ca.data_inizio <= dataDecorrenza) &&
                   (!ca.data_fine || ca.data_fine >= dataDecorrenza);
        });
        if (match) return match;
    }
    return getCanoneAttuale(contrattoId) || canoni[canoni.length - 1];
}

// Canone che copre ESATTAMENTE una data (il cui periodo la contiene).
// A differenza di getCanonePerScadenza non ha fallback: se la data cade in
// un buco tra canoni (o prima del primo / dopo l'ultimo) restituisce null.
function getCanoneCheCopre(contrattoId, data) {
    if (!data) return null;
    return getCanoniByContratto(contrattoId).find(function(ca) {
        return (!ca.data_inizio || ca.data_inizio <= data) &&
               (!ca.data_fine || ca.data_fine >= data);
    }) || null;
}

// Canone di riferimento di una scadenza di pagamento: il canone il cui
// periodo contiene la DATA DI PAGAMENTO della scadenza (prossima_scadenza),
// cioè quello stampato sotto la data nella lista Scadenze e quello su cui il
// Modello F24 basa importo e Dettaglio Calcolo. Solo se nessun canone copre
// quella data (es. buco tra canoni) si usa il canone che copre la decorrenza
// dell'annualità (l'anniversario del contratto), infine il fallback storico
// (canone attuale / ultimo canone).
function getCanoneRiferimentoScadenza(s) {
    var c = getContrattoById(s.contratto_id);
    if (!c) return null;
    // Canone che copre la data di pagamento: riferimento del versamento
    var canone = getCanoneCheCopre(c.id, s.prossima_scadenza);
    if (!canone) canone = getCanoneCheCopre(c.id, s.data_decorrenza);
    return canone || getCanonePerScadenza(c.id, s.data_decorrenza);
}

// Una scadenza di pagamento non compare nelle liste quando il canone che
// copre la sua DATA DI PAGAMENTO (prossima_scadenza) è a cedolare secca,
// in coerenza con il canone stampato sotto la scadenza nella lista: se la
// data di pagamento cade in un periodo a cedolare secca non c'è un
// versamento da effettuare in quel periodo. Es. imposta dell'annualità
// 18/09/27 -> 17/09/28 da pagare il 18/10/28: la data di pagamento cade nel
// canone a cedolare successivo (18/09/28 -> 17/09/31) e la scadenza non
// compare in lista. Fallback alla decorrenza se la data di pagamento non è
// disponibile.
function isScadenzaCedolare(s) {
    var c = getContrattoById(s.contratto_id);
    if (!c) return false;
    var canone = getCanoneCheCopre(c.id, s.prossima_scadenza) || getCanoneCheCopre(c.id, s.data_decorrenza);
    return !!(canone && canone.tassazione_cedolare_secca);
}

// Una scadenza che va oltre il termine del contratto non deve essere elencata:
// il termine è la data di chiusura se presente, altrimenti la data di scadenza
// del contratto (o la data di scadenza del rinnovo, se impostata). Es. scadenza
// 14/02/28 di un contratto scaduto il 30/09/27: non ci sono più versamenti da
// effettuare e la scadenza non compare in lista.
function isScadenzaOltreTermine(s) {
    var c = getContrattoById(s.contratto_id);
    if (!c || !s.prossima_scadenza) return false;
    var limite = c.data_chiusura || getContrattoScadenzaEffettiva(c);
    return !!limite && s.prossima_scadenza > limite;
}

function getPersonaF24Nome(p) {
    if (!p) return 'N/A';
    if (p.ragione_sociale && !p.nome && !p.cognome) return p.ragione_sociale;
    return ((p.cognome || '') + ' ' + (p.nome || '')).trim() || 'N/A';
}

function getPersonaF24TipoLabel(p) {
    return (p && p.ragione_sociale && !p.nome && !p.cognome) ? 'Ragione Sociale' : 'Cognome / Nome';
}

// Data di chiusura del legame persona-contratto (tabelle ponte);
// fallback alla data di chiusura del contratto se non ci sono legami specifici.
function getPersonaRelDataChiusura(contrattoId, personaId, tipo) {
    var rels = tipo === 'loc' ? appData.contratto_locatori : appData.contratto_conduttori;
    var rel = rels.find(function(r) { return r.contratto_id === contrattoId && r.persona_id === personaId; });
    if (rel && rel.data_chiusura) return rel.data_chiusura;
    var c = getContrattoById(contrattoId);
    return c ? c.data_chiusura : null;
}

function generateF24Pdf(scadenzaId) {
    if (typeof jspdf === 'undefined') { showToast('Libreria PDF non disponibile, ricarica la pagina', 'error'); return; }
    var s = appData.scadenze.find(function(x) { return x.id === scadenzaId; });
    if (!s) return;
    var c = getContrattoById(s.contratto_id);
    if (!c) { showToast('Contratto non trovato', 'error'); return; }

    // Nel Modello F24 vanno elencati solo locatori/conduttori ancora attivi (senza data di chiusura)
    var locs = getLocatoriByContratto(c.id).filter(function(p) { return !getPersonaRelDataChiusura(c.id, p.id, 'loc'); });
    var conds = getConduttoriByContratto(c.id).filter(function(p) { return !getPersonaRelDataChiusura(c.id, p.id, 'cond'); });
    // Canone di riferimento: quello stampato sotto la data nella lista Scadenze,
    // cioè quello il cui periodo contiene la DATA DI PAGAMENTO (prossima_scadenza)
    var canone = getCanoneRiferimentoScadenza(s);

    // Importo: se il canone ha una percentuale, = percentuale sul canone annuo
    var percentuale = canone ? (parseFloat(canone.percentuale) || 0) : 0;
    var importo;
    if (percentuale > 0 && canone) {
        importo = Math.round((percentuale / 100) * (parseFloat(canone.importo) || 0) * 100) / 100;
    } else if (canone && parseFloat(canone.valore_assoluto) > 0) {
        importo = parseFloat(canone.valore_assoluto);
    } else {
        importo = parseFloat(s.importo) || 0;
    }

    // Data mostrata in alto nel Modello F24: la stessa della colonna
    // "Prossima Scadenza" nella sezione Scadenze (vedi getScadenzaDataMostrata).
    var scadenzaMostrata = getScadenzaDataMostrata(s) || s.prossima_scadenza || s.data_decorrenza;

    // L'anno di versamento deve corrispondere all'anno della scadenza
    // (prossima_scadenza = data di pagamento), non all'anno corrente.
    var annoVersamento = s.prossima_scadenza ? new Date(s.prossima_scadenza).getFullYear()
        : (s.data_decorrenza ? new Date(s.data_decorrenza).getFullYear()
        : new Date().getFullYear());
    var doc = new jspdf.jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    var W = doc.internal.pageSize.getWidth();
    var M = 42;
    var y = 0;
    var DARK = [15, 23, 42], GRAY = [100, 116, 139], LIGHT = [241, 245, 249];

    function ensureSpace(h) { if (y + h > 800) { doc.addPage(); y = 64; } }

    function sectionTitle(title) {
        ensureSpace(46);
        y += 12;
        doc.setFillColor(79, 70, 229);
        doc.rect(M, y - 11, 5, 13, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11.5);
        doc.setTextColor(DARK[0], DARK[1], DARK[2]);
        doc.text(title, M + 12, y);
        y += 8;
    }

    function field(label, value) {
        ensureSpace(46);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(GRAY[0], GRAY[1], GRAY[2]);
        doc.text(String(label).toUpperCase(), M, y);
        doc.setFillColor(LIGHT[0], LIGHT[1], LIGHT[2]);
        doc.roundedRect(M, y + 4, W - 2 * M, 26, 3, 3, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(DARK[0], DARK[1], DARK[2]);
        doc.text(String(value), M + 8, y + 21);
        y += 42;
    }

    // Header
    doc.setFillColor(DARK[0], DARK[1], DARK[2]);
    doc.rect(0, 0, W, 96, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(25);
    doc.text('MODELLO F24', M, 48);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(203, 213, 225);
    doc.text('Versamento Imposta di Registro - Contratti di Locazione', M, 68);
    doc.text('Scadenza: ' + formatDate(scadenzaMostrata) + '  -  Contratto: ' + (c.identificativo || '#' + c.id), M, 84);
    y = 120;

    // Locatore
    sectionTitle('LOCATORE');
    if (locs.length === 0) {
        field('Cognome / Nome', 'N/A');
    } else {
        locs.forEach(function(p, i) {
            if (i > 0) y += 8;
            field(getPersonaF24TipoLabel(p), getPersonaF24Nome(p));
            field('Codice Fiscale', p.codice_fiscale || 'N/A');
        });
    }

    // Conduttore
    sectionTitle('CONDUTTORE');
    if (conds.length === 0) {
        field('Cognome / Nome', 'N/A');
    } else {
        conds.forEach(function(p, i) {
            if (i > 0) y += 8;
            field(getPersonaF24TipoLabel(p), getPersonaF24Nome(p));
            field('Codice Fiscale', p.codice_fiscale || 'N/A');
        });
    }

    // Dati versamento (griglia stile F24)
    sectionTitle('DATI VERSAMENTO');
    var boxW = (W - 2 * M - 14) / 2;
    var boxH = 54;
    var boxY = y;
    function f24box(label, value, x) {
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(1);
        doc.roundedRect(x, boxY, boxW, boxH, 3, 3, 'S');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(GRAY[0], GRAY[1], GRAY[2]);
        doc.text(String(label).toUpperCase(), x + 9, boxY + 15);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(DARK[0], DARK[1], DARK[2]);
        doc.text(String(value), x + 9, boxY + boxH - 15);
    }
    ensureSpace(2 * boxH + 24);
    f24box('Controparte', '63', M);
    f24box('Contratto', c.identificativo || '#' + c.id, M + boxW + 14);
    boxY += boxH + 10;
    f24box('Anno di versamento', annoVersamento, M);
    f24box('Importo a debito', formatCurrency(importo), M + boxW + 14);
    y = boxY + boxH + 18;

    // Dettaglio calcolo
    if (canone) {
        var annoCanone = canone.data_inizio ? new Date(canone.data_inizio).getFullYear() : '';
        var periodo = (canone.data_inizio ? formatDate(canone.data_inizio) : '-') + ' / ' + (canone.data_fine ? formatDate(canone.data_fine) : '-');
        sectionTitle('DETTAGLIO CALCOLO');
        field('Canone annuo di riferimento' + (annoCanone ? ' - Anno ' + annoCanone : ''), formatCurrency(canone.importo) + '   (' + periodo + ')');
        if (percentuale > 0) {
            field('Percentuale applicata sul canone', percentuale + '%  =  ' + formatCurrency(importo));
        } else {
            field('Importo versamento', formatCurrency(importo));
        }
        // "A carico di" ha senso solo se c'è l'imposta di registro
        if (percentuale > 0 || parseFloat(canone.valore_assoluto) > 0) {
            field('A carico di', getCanoneACaricoDiLabel(canone.a_carico_di));
        }
    }

    // Footer
    ensureSpace(40);
    y += 10;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(GRAY[0], GRAY[1], GRAY[2]);
    doc.text('Documento generato automaticamente il ' + formatDate(new Date().toISOString().slice(0, 10)) + ' - Studio Santantonio', M, y);

    // Nel nome file includiamo l'anno del canone di riferimento così scadenze
    // diverse dello stesso contratto generano file distinti
    var annoRif = canone && canone.data_inizio ? new Date(canone.data_inizio).getFullYear() : (s.data_decorrenza ? new Date(s.data_decorrenza).getFullYear() : '');
    var nomeFile = 'F24_' + (c.identificativo || 'contratto-' + c.id).replace(/[^a-zA-Z0-9_-]+/g, '-') + (annoRif ? '_' + annoRif : '') + '.pdf';
    doc.save(nomeFile);
    showToast('PDF Modello F24 generato', 'success');
}

// --- PDF riepilogo completo contratto ---
// Genera un PDF con tutte le informazioni del contratto: dati generali,
// immobile, tutti i locatori e conduttori (anche con data di chiusura),
// tutti i canoni annuali e le note.
function generateContrattoPdf(contrattoId) {
    if (typeof jspdf === 'undefined') { showToast('Libreria PDF non disponibile, ricarica la pagina', 'error'); return; }
    var c = getContrattoById(contrattoId);
    if (!c) { showToast('Contratto non trovato', 'error'); return; }

    var doc = new jspdf.jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    var W = doc.internal.pageSize.getWidth();
    var M = 42;
    var y = 0;
    var DARK = [15, 23, 42], GRAY = [100, 116, 139], LIGHT = [241, 245, 249];

    function ensureSpace(h) { if (y + h > 800) { doc.addPage(); y = 64; } }

    function sectionTitle(title) {
        ensureSpace(46);
        y += 12;
        doc.setFillColor(79, 70, 229);
        doc.rect(M, y - 11, 5, 13, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11.5);
        doc.setTextColor(DARK[0], DARK[1], DARK[2]);
        doc.text(title, M + 12, y);
        y += 8;
    }

    // Riga di campi affiancati (1 o più colonne) nello stile del Modello F24
    function fieldRow(labels, values) {
        ensureSpace(46);
        var n = labels.length;
        var gap = 14;
        var w = (W - 2 * M - gap * (n - 1)) / n;
        for (var i = 0; i < n; i++) {
            var fx = M + i * (w + gap);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(GRAY[0], GRAY[1], GRAY[2]);
            doc.text(String(labels[i]).toUpperCase(), fx, y);
            doc.setFillColor(LIGHT[0], LIGHT[1], LIGHT[2]);
            doc.roundedRect(fx, y + 4, w, 26, 3, 3, 'F');
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(11);
            doc.setTextColor(DARK[0], DARK[1], DARK[2]);
            doc.text(String(values[i]), fx + 8, y + 21);
        }
        y += 42;
    }

    function field(label, value) { fieldRow([label], [value]); }

    // Header
    doc.setFillColor(DARK[0], DARK[1], DARK[2]);
    doc.rect(0, 0, W, 96, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text('RIEPILOGO CONTRATTO', M, 46);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(203, 213, 225);
    doc.text('Contratto: ' + (c.identificativo || '#' + c.id), M, 66);
    doc.text('Generato il ' + formatDate(new Date().toISOString().slice(0, 10)) + ' - Studio Santantonio', M, 82);
    y = 120;

    // Dati generali
    sectionTitle('DATI GENERALI');
    fieldRow(['Identificativo', 'Stato'], [c.identificativo || 'N/A', getStatusLabel(calcContrattoStato(c))]);
    fieldRow(['Decorrenza', 'Scadenza'], [formatDate(c.data_decorrenza), formatDate(c.data_scadenza)]);
    fieldRow(['Scadenza Rinnovo', 'Chiusura'], [c.data_scadenza_rinnovo ? formatDate(c.data_scadenza_rinnovo) : '-', c.data_chiusura ? formatDate(c.data_chiusura) : '-']);
    var scadEffPdf = getContrattoScadenzaEffettiva(c);
    var dlPdf = scadEffPdf ? daysUntil(scadEffPdf) : null;
    var rimanenzaPdf = c.data_chiusura ? 'Chiuso' : (dlPdf === null ? '-' : (dlPdf > 0 ? dlPdf + ' giorni alla scadenza' : (dlPdf === 0 ? 'Scade oggi' : 'Scaduto da ' + Math.abs(dlPdf) + ' giorni')));
    field('Rimanenza', rimanenzaPdf);

    // Immobili (tutti)
    sectionTitle('IMMOBILI');
    var immsPdf = getImmobiliRelsByContratto(c.id);
    if (immsPdf.length === 0) {
        field('Immobile', 'N/A');
    } else {
        immsPdf.forEach(function(im) {
            field('Indirizzo', im.indirizzo + ', ' + im.citta);
            fieldRow(['Foglio', 'Particella', 'Sub'], [im.foglio || '-', im.particella || '-', im.sub || '-']);
            field('APE', im.ape ? 'Presente' : 'Non presente');
        });
    }

    // Locatori (tutti, anche cessati)
    sectionTitle('LOCATORI');
    var locRelsPdf = getLocatoriRelsByContratto(c.id);
    if (locRelsPdf.length === 0) {
        field('Locatori', 'N/A');
    } else {
        locRelsPdf.forEach(function(lr) {
            var p = lr.persona;
            // Nome e cognome (o ragione sociale) in un riquadro azzurrino,
            // come il codice fiscale
            field(getPersonaF24TipoLabel(p), getPersonaLabelCognomeNome(p));
            field('Codice Fiscale', p.codice_fiscale || 'N/A');
            fieldRow(['Data Inizio', 'Data Chiusura'], [lr.data_decorrenza ? formatDate(lr.data_decorrenza) : '-', lr.data_chiusura ? formatDate(lr.data_chiusura) : '-']);
        });
    }

    // Conduttori (tutti, anche cessati)
    sectionTitle('CONDUTTORI');
    var condRelsPdf = getConduttoriRelsByContratto(c.id);
    if (condRelsPdf.length === 0) {
        field('Conduttori', 'N/A');
    } else {
        condRelsPdf.forEach(function(cr) {
            var p = cr.persona;
            // Nome e cognome (o ragione sociale) in un riquadro azzurrino,
            // come il codice fiscale
            field(getPersonaF24TipoLabel(p), getPersonaLabelCognomeNome(p));
            field('Codice Fiscale', p.codice_fiscale || 'N/A');
            fieldRow(['Data Inizio', 'Data Chiusura'], [cr.data_decorrenza ? formatDate(cr.data_decorrenza) : '-', cr.data_chiusura ? formatDate(cr.data_chiusura) : '-']);
        });
    }

    // Canoni annuali (tutti), ordinati per data di inizio
    sectionTitle('CANONI ANNUALI');
    var canoniPdf = getCanoniByContratto(c.id).slice().sort(function(a, b) {
        return (a.data_inizio || '9999-12-31').localeCompare(b.data_inizio || '9999-12-31');
    });
    if (canoniPdf.length === 0) {
        field('Canone Annuale', '-');
    } else {
        canoniPdf.forEach(function(ca) {
            var periodoPdf = (ca.data_inizio ? formatDate(ca.data_inizio) : '-') + ' → ' + (ca.data_fine ? formatDate(ca.data_fine) : '-');
            field('Canone', periodoPdf);
            fieldRow(['Importo', 'Tassazione'], [formatCurrency(ca.importo), getCanoneTaxLabel(ca)]);
            if (parseFloat(ca.percentuale) > 0 || parseFloat(ca.valore_assoluto) > 0) {
                fieldRow(['Percentuale', 'Valore Assoluto'], [(parseFloat(ca.percentuale) || 0) + '%', parseFloat(ca.valore_assoluto) > 0 ? formatCurrency(ca.valore_assoluto) : '-']);
                fieldRow(['A carico di'], [getCanoneACaricoDiLabel(ca.a_carico_di)]);
            }
        });
    }

    // Note
    sectionTitle('NOTE');
    ensureSpace(46);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(DARK[0], DARK[1], DARK[2]);
    var noteLines = doc.splitTextToSize(c.note || 'Nessuna nota', W - 2 * M);
    doc.text(noteLines, M, y);
    y += noteLines.length * 14 + 8;

    // Footer
    ensureSpace(30);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(GRAY[0], GRAY[1], GRAY[2]);
    doc.text('Documento generato automaticamente - Studio Santantonio', M, y);

    var nomeFilePdf = 'Contratto_' + (c.identificativo || 'contratto-' + c.id).replace(/[^a-zA-Z0-9_-]+/g, '-') + '.pdf';
    doc.save(nomeFilePdf);
    showToast('PDF riepilogo contratto generato', 'success');
}

// --- Render Scadenze ---
function getContrattoById(id) {
    return appData.contratti.find(function(c) { return c.id === id; }) || null;
}
// Urgenza scadenza di un contratto: scaduto o in scadenza entro 30 giorni (anticipo fisso)
function getContrattoUrgenza(c) {
    var scad = getContrattoScadenzaEffettiva(c);
    if (!scad || c.data_chiusura) return null;
    var gg = daysUntil(scad);
    if (gg <= 0) return { type: 'scaduta', label: 'Scaduta', days: gg };
    if (gg <= 30) return { type: 'in-scadenza', label: 'In scadenza', days: gg };
    return null;
}

// Snapshot dell'ultima vista disegnata nella pagina Scadenze (tipo di elenco,
// filtro di stato e righe): lo usa l'esportazione Excel per generare un file
// identico a ciò che si vede, con gli stessi filtri e lo stesso ordine.
var ultimaVistaScadenze = null;

async function renderScadenze() {
    var tipo = document.getElementById('filterScadenzaTipo').value;

    // Stats: scadenze da pagare, scadute e completate; contratti non scaduti e scaduti.
    // Le scadenze il cui canone di riferimento (quello che copre la data di
    // pagamento) è a cedolare secca non vengono contate.
    var inAttesa = appData.scadenze.filter(function(s) { return s.stato === 'in-attesa' && !isScadenzaCedolare(s) && !isScadenzaOltreTermine(s); });
    document.getElementById('statScadenzeInAttesa').textContent = inAttesa.length;

    var elScadute = document.getElementById('statScadenzeScadute');
    var elCompletate = document.getElementById('statScadenzeCompletate');
    if (elScadute) {
        // Scadute = scadenze archiviate in automatico (stato 'scaduta');
        // quelle ancora in attesa con data nel passato vengono contate comunque.
        elScadute.textContent = appData.scadenze.filter(function(s) {
            if (isScadenzaCedolare(s)) return false;
            if (s.stato === 'scaduta') return true;
            return s.stato === 'in-attesa' && !isScadenzaOltreTermine(s) && s.prossima_scadenza && daysUntil(s.prossima_scadenza) <= 0;
        }).length;
    }
    if (elCompletate) {
        // Completate = solo i versamenti effettuati manualmente dall'utente.
        elCompletate.textContent = appData.scadenze.filter(function(s) {
            return isScadenzaCompletata(s) && !isScadenzaCedolare(s);
        }).length;
    }

    var elCNS = document.getElementById('statContrattiNonScaduti');
    var elCS = document.getElementById('statContrattiScaduti');
    if (elCNS) {
        elCNS.textContent = appData.contratti.filter(function(c) {
            return !c.data_chiusura && getContrattoScadenzaEffettiva(c) && daysUntil(getContrattoScadenzaEffettiva(c)) > 0;
        }).length;
    }
    if (elCS) {
        elCS.textContent = appData.contratti.filter(function(c) {
            return !c.data_chiusura && getContrattoScadenzaEffettiva(c) && daysUntil(getContrattoScadenzaEffettiva(c)) <= 0;
        }).length;
    }
    var elCChiusi = document.getElementById('statContrattiChiusi');
    if (elCChiusi) {
        elCChiusi.textContent = appData.contratti.filter(function(c) {
            return !!c.data_chiusura;
        }).length;
    }

    // Sottotitolo in base alla lista scelta
    var subEl = document.getElementById('scadenzeSubtitle');
    if (subEl) subEl.textContent = tipo === 'contratti' ? 'Scadenza dei contratti di locazione' : 'Versamento Imposta di Registro 30gg';

    // Filtro di stato: per i pagamenti "Da pagare / Archiviate" (scadute +
    // completate), per i contratti "Non scaduti / Scaduti". Le voci si adattano.
    var statoSel = document.getElementById('filterScadenzaStato');
    var statoFiltro = statoSel ? statoSel.value : 'tutti';
    if (statoSel) {
        var optStato = tipo === 'pagamenti'
            ? [{ v: 'tutti', l: 'Da pagare' }, { v: 'archiviate', l: 'Archiviate' }]
            : [{ v: 'non-scaduti', l: 'Non scaduti' }, { v: 'scaduti', l: 'Scaduti/Chiusi' }];
        statoSel.innerHTML = optStato.map(function(o) { return '<option value="' + o.v + '">' + o.l + '</option>'; }).join('');
        statoSel.value = optStato.some(function(o) { return o.v === statoFiltro; }) ? statoFiltro : optStato[0].v;
        statoFiltro = statoSel.value;
    }

    // Intestazione della colonna: per i contratti scaduti/chiusi la colonna
    // mostra l'esito (Scaduto il / Chiuso il) invece della prossima scadenza.
    var prossimaTh = document.getElementById('scadenzeProssimaTh');
    if (prossimaTh) prossimaTh.textContent = (tipo === 'contratti' && statoFiltro === 'scaduti') ? 'Esito' : 'Prossima Scadenza';

    // Normalizza gli elementi da mostrare in voci comuni. La lista è ordinata
    // per data di scadenza: la più vicina per prima (le date mancanti in fondo).
    var items = [];
    if (tipo === 'contratti') {
        var contrattiFiltro = appData.contratti.filter(function(c) { return getContrattoScadenzaEffettiva(c); });
        if (statoFiltro === 'scaduti') {
            // Scaduti = scadenza effettiva passata oppure contratto chiuso
            // (con data di chiusura): i chiusi compaiono solo qui.
            contrattiFiltro = contrattiFiltro.filter(function(c) {
                return c.data_chiusura || daysUntil(getContrattoScadenzaEffettiva(c)) <= 0;
            });
        } else {
            contrattiFiltro = contrattiFiltro.filter(function(c) {
                return !c.data_chiusura && daysUntil(getContrattoScadenzaEffettiva(c)) > 0;
            });
        }
        // Ordinamento per data: i non scaduti dalla più vicina a oggi in
        // avanti, i Scaduti/Chiusi dalla più recente a oggi all'indietro.
        // Per i chiusi la data di riferimento è la data di chiusura, per gli
        // altri la scadenza effettiva. A parità di data, ordine alfabetico
        // per locatore e poi conduttore.
        items = contrattiFiltro
            .sort(function(a, b) {
                var dataRif = function(c) {
                    return c.data_chiusura || getContrattoScadenzaEffettiva(c) || '9999-12-31';
                };
                var cmp = (statoFiltro === 'scaduti')
                    ? dataRif(b).localeCompare(dataRif(a))
                    : dataRif(a).localeCompare(dataRif(b));
                if (cmp !== 0) return cmp;
                var la = getLocatoriCognomeNomeLabel(a.id);
                var lb = getLocatoriCognomeNomeLabel(b.id);
                cmp = la.localeCompare(lb, 'it');
                if (cmp !== 0) return cmp;
                return getConduttoriCognomeNomeLabel(a.id).localeCompare(getConduttoriCognomeNomeLabel(b.id), 'it');
            })
            .map(function(c) {
                return {
                    locLabel: getLocatoriCognomeNomeLabel(c.id),
                    condLabel: getConduttoriCognomeNomeLabel(c.id),
                    scadenza: getContrattoScadenzaEffettiva(c),
                    urg: getContrattoUrgenza(c),
                    // Stato per la colonna esito: chiuso (data di chiusura) o
                    // scaduto (scadenza effettiva passata)
                    chiuso: !!c.data_chiusura,
                    scaduto: !c.data_chiusura && daysUntil(getContrattoScadenzaEffettiva(c)) <= 0,
                    dataChiusura: c.data_chiusura,
                    actions: '<button class="btn btn-sm btn-outline" data-action="view-contratto" data-id="' + c.id + '"><i class="fas fa-eye"></i> Dettagli</button>'
                };
            });
    } else {
        var scadenzeFiltro = appData.scadenze.slice();
        // Le scadenze il cui canone di riferimento (quello che copre la data
        // di pagamento) è a cedolare secca non vengono mai listate: non ci
        // sono versamenti da effettuare in quel periodo.
        // Le scadenze oltre il termine del contratto (chiusura, scadenza o
        // scadenza del rinnovo) non vengono mai listate: non ci sono più
        // versamenti da effettuare.
        if (statoFiltro === 'archiviate') {
            // Archiviate = completate manualmente + scadute (archiviate in automatico)
            scadenzeFiltro = scadenzeFiltro.filter(function(s) {
                if (isScadenzaCedolare(s)) return false;
                if (s.stato === 'scaduta') return true;
                if (s.stato === 'completata' || s.stato === 'completato') return true;
                return s.stato === 'in-attesa' && !isScadenzaOltreTermine(s) && s.prossima_scadenza && daysUntil(s.prossima_scadenza) <= 0;
            });
        } else {
            scadenzeFiltro = scadenzeFiltro.filter(function(s) { return s.stato === 'in-attesa' && !isScadenzaCedolare(s) && !isScadenzaOltreTermine(s); });
        }
        // Ordinamento per data di scadenza (la più vicina per prima); nella
        // lista "Archiviate" dalla più recente all'indietro, come per i
        // contratti scaduti/chiusi. A parità di data, ordine alfabetico per
        // locatore e poi per conduttore.
        items = scadenzeFiltro
            .sort(function(a, b) {
                var ca = getContrattoById(a.contratto_id);
                var cb = getContrattoById(b.contratto_id);
                var la = ca ? getLocatoriCognomeNomeLabel(ca.id) : 'N/A';
                var lb = cb ? getLocatoriCognomeNomeLabel(cb.id) : 'N/A';
                var da = a.prossima_scadenza, db2 = b.prossima_scadenza; var cmp = (!da || !db2) ? (!da && !db2 ? 0 : (!da ? 1 : -1)) : ((statoFiltro === 'archiviate') ? db2.localeCompare(da) : da.localeCompare(db2));
                if (cmp !== 0) return cmp;
                var coa = ca ? getConduttoriCognomeNomeLabel(ca.id) : 'N/A';
                var cob = cb ? getConduttoriCognomeNomeLabel(cb.id) : 'N/A';
                cmp = la.localeCompare(lb, 'it');
                if (cmp !== 0) return cmp;
                return coa.localeCompare(cob, 'it');
            })
            .map(function(s) {
                var c = getContrattoById(s.contratto_id);
                // Riferimento al canone: numero, periodo e importo della scadenza
                var canoneInfo = null;
                if (c) {
                    // Riferimento al canone: quello il cui periodo contiene la DATA DI
                    // PAGAMENTO della scadenza (prossima_scadenza), lo stesso usato dal
                    // Modello F24 nel Dettaglio Calcolo. Es. la scadenza del 18/10/2026
                    // riporta il canone 18/09/2026 -> 17/09/2027 perché quella data
                    // rientra in quel periodo.
                    var canone = getCanoneRiferimentoScadenza(s);
                    if (canone) {
                        var canoniC = getCanoniByContratto(c.id);
                        var idx = canoniC.indexOf(canone);
                        canoneInfo = 'Canone ' + (idx >= 0 ? (idx + 1) : '') +
                            ' · ' + formatDate(canone.data_inizio) + ' → ' + formatDate(canone.data_fine) +
                            ' · ' + formatCurrency(canone.importo);
                    }
                }
                var isCompletata = isScadenzaCompletata(s);
                return {
                    locLabel: c ? getLocatoriCognomeNomeLabel(c.id) : 'N/A',
                    condLabel: c ? getConduttoriCognomeNomeLabel(c.id) : 'N/A',
                    // Nella lista si mostra il giorno prima della scadenza
                    // effettiva (solo visualizzazione: vedi getScadenzaDataMostrata)
                    scadenza: getScadenzaDataMostrata(s),
                    urg: getScadenzaUrgenza(s),
                    completata: isCompletata,
                    scaduta: s.stato === 'scaduta',
                    dataCompletamento: s.data_completamento,
                    canoneInfo: canoneInfo,
                    actions: scadenzaF24Btn(s) + scadenzaDoneBtn(s),
                    restoreBtn: scadenzaRestoreBtn(s)
                };
            });
    }

    // La colonna Azioni (Completa / F24) esiste solo per le scadenze di
    // pagamento non archiviate; nella lista "Archiviate" c'è solo la colonna
    // Ripristina per riportare tra quelle da pagare una scadenza completata
    // per errore o scaduta e ancora da saldare.
    var hasAzioni = tipo === 'pagamenti' && statoFiltro !== 'archiviate';
    var hasRestore = tipo === 'pagamenti' && statoFiltro === 'archiviate';
    var azioniTh = document.getElementById('scadenzeAzioniTh');
    if (azioniTh) azioniTh.style.display = (hasAzioni || hasRestore) ? '' : 'none';

    function badgeHtml(it) {
        // Contratti scaduti/chiusi: al posto della prossima scadenza la
        // colonna mostra l'esito, in rosso per gli scaduti e in grigio per i
        // chiusi.
        if (tipo === 'contratti') {
            if (it.chiuso) {
                return '<span class="status-badge contratto-chiuso"><i class="fas fa-lock"></i> Chiuso il ' + formatDate(it.dataChiusura) + '</span>';
            }
            if (it.scaduto) {
                return '<span class="status-badge scaduto"><i class="fas fa-exclamation-circle"></i> Scaduto il ' + formatDate(it.scadenza) + '</span>';
            }
        }
        var proxHtml = formatDate(it.scadenza);
        if (it.completata) {
            // Scadenza archiviata e completata: badge verde con data di completamento
            proxHtml += ' <span class="status-badge attivo"><i class="fas fa-check"></i> Completata' +
                (it.dataCompletamento ? ' · ' + formatDate(it.dataCompletamento) : '') + '</span>';
        } else if (it.scaduta) {
            // Scadenza archiviata in automatico perché passata: badge rosso "Scaduta"
            proxHtml += ' <span class="status-badge scaduto"><i class="fas fa-exclamation-circle"></i> Scaduta</span>';
        } else if (it.urg) {
            proxHtml += ' <span class="status-badge ' + it.urg.type + '">' + it.urg.label + (it.urg.days > 0 ? ' · ' + it.urg.days + ' gg' : '') + '</span>';
        }
        if (it.canoneInfo) proxHtml += '<div class="scadenza-canone">' + it.canoneInfo + '</div>';
        return proxHtml;
    }

    var tbody = document.getElementById('scadenzeTableBody');
    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="' + ((hasAzioni || hasRestore) ? 4 : 3) + '"><div class="empty-state"><i class="fas fa-calendar"></i><p>Nessuna scadenza trovata</p></div></td></tr>';
    } else {
        tbody.innerHTML = items.map(function(it) {
            var rowCls = it.urg ? ' alert-' + it.urg.type : (it.chiuso ? ' alert-chiusa' : (it.completata ? ' alert-completata' : (it.scaduta ? ' alert-scaduta' : '')));
            return '<tr' + (rowCls ? ' class="' + rowCls.trim() + '"' : '') + '>' +
                '<td>' + it.locLabel + '</td>' +
                '<td>' + it.condLabel + '</td>' +
                '<td>' + badgeHtml(it) + '</td>' +
                (hasAzioni ? '<td><div class="scadenza-actions">' + it.actions + '</div></td>' : '') +
                (hasRestore ? '<td><div class="scadenza-actions">' + (it.restoreBtn || '') + '</div></td>' : '') +
                '</tr>';
        }).join('');
    }

    // Snapshot della vista appena disegnata (filtri e ordine inclusi)
    ultimaVistaScadenze = { tipo: tipo, statoFiltro: statoFiltro, items: items };
}



// --- Filter Listeners ---


// INIT
// ============================================
document.addEventListener('DOMContentLoaded', async function() {
    // Migrazione: i vecchi flag di eliminazione (valore '1', senza data di
    // riferimento) potevano bloccare per sempre le notifiche di un
    // contratto/scadenza anche quando la data cambiava. Vengono rimossi
    // una tantum: la notifica eventualmente ancora attuale ricompare una
    // sola volta e può essere rieliminata (ora l'eliminazione è automatica
    // alla chiusura del pannello e resta legata alla data, quindi non blocca
    // più le notifiche future).
    // Vengono rimossi anche i vecchi segni di lettura ('notifSeen_'), non più
    // usati: le notifiche si eliminano chiudendo il pannello.
    var daPulire = [];
    for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        if (k.indexOf('notifSeen_') === 0 ||
            (k.indexOf('notifDismissed_') === 0 && localStorage.getItem(k) === '1')) {
            daPulire.push(k);
        }
    }
    daPulire.forEach(function(k) { localStorage.removeItem(k); });

    await loadAllData();
    // All'avvio si apre subito la sezione Generale (la pagina è già 'active'
    // nel markup, insieme alla sua voce nel menu).
    aggiornaTitoloSezione('generale');
    renderNotifications();
    try { renderGenerale(); } catch(e) { console.error('Generale error:', e); }

    // Altezza regolabile della finestra in basso.

    // Finestra di dettaglio della pagina Generale (grip in alto, schermo intero)
    initDettaglioGenerale();
});
