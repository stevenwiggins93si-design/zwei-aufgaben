'use strict';
// Zwei Dinge – nur wenige Aufgaben gleichzeitig. Daten nur im localStorage dieses Geräts.

const STORAGE_KEY = 'zweiDinge.v1';
const COLS = [
  { id: 'backlog', label: 'Sammelliste', short: 'Sammeln' },
  { id: 'woche', label: 'Als Nächstes', short: 'Nächstes' },
  { id: 'arbeit', label: 'Jetzt dran', short: 'Jetzt' },
  { id: 'wartet', label: 'Wartet auf …', short: 'Wartet' },
  { id: 'fertig', label: 'Erledigt', short: 'Erledigt' },
];
const COL_IDS = COLS.map((c) => c.id);
const colLabel = (id) => (COLS.find((c) => c.id === id) || {}).label || id;
// Reiter unten -> wohin eine darauf gezogene Aufgabe kommt
const TABS = [
  { id: 'jetzt', label: 'Jetzt', drop: 'woche' },
  { id: 'sammeln', label: 'Sammeln', drop: 'backlog' },
  { id: 'ziele', label: 'Ziele', drop: null },
];

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : 'noch nie');
const clampWip = (n) => Math.min(5, Math.max(1, Math.round(+n) || 2));

// ---------- Daten ----------
const emptyState = () => ({ version: 1, wip: 2, theme: 'auto', lastBackup: null, goals: [], projects: [], tasks: [] });

/** Prüft und bereinigt Daten (auch beim Laden eines Backups). Nimmt auch das Format des Artifacts „Zwei Dinge“. */
function normalize(input) {
  const d = input && input.data && Array.isArray(input.data.tasks) ? input.data : input;
  if (!d || !Array.isArray(d.tasks)) throw new Error('Keine gültige Sicherung');
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  const goals = (d.goals || [])
    .filter((g) => g && typeof g.id === 'string')
    .map((g) => ({ id: g.id, name: str(g.name ?? g.title, 120) || 'Ziel' }));
  const goalIds = new Set(goals.map((g) => g.id));
  const projects = (d.projects || [])
    .filter((p) => p && typeof p.id === 'string')
    .map((p) => ({ id: p.id, name: str(p.name ?? p.title, 120) || 'Projekt', goalId: goalIds.has(p.goalId) ? p.goalId : null }));
  const projectIds = new Set(projects.map((p) => p.id));
  const tasks = d.tasks
    .filter((t) => t && typeof t.id === 'string' && (t.text ?? t.title) != null)
    .map((t) => {
      const col = COL_IDS.includes(t.col) ? t.col : (t.done === true ? 'fertig' : 'backlog');
      const project = t.project ?? t.projectId;
      const doneAt = col === 'fertig' ? Number(t.doneAt ?? (typeof t.done === 'number' ? t.done : 0)) || Date.now() : null;
      return {
        id: t.id,
        text: str(t.text ?? t.title, 200) || 'Ohne Titel',
        col,
        order: Number(t.order ?? t.o) || 0,
        project: projectIds.has(project) ? project : null,
        note: str(t.note, 2000),
        waitFor: str(t.waitFor, 120),
        done: col === 'fertig',
        createdAt: Number(t.createdAt ?? t.created) || Date.now(),
        doneAt,
      };
    });
  const theme = ['auto', 'light', 'dark'].includes(d.theme) ? d.theme : 'auto';
  return { version: 1, wip: clampWip(d.wip), theme, lastBackup: Number(d.lastBackup) || null, goals, projects, tasks };
}

let canStore = true;
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : emptyState();
  } catch (e) {
    console.error('Laden fehlgeschlagen', e);
    try { localStorage.setItem('zweiDinge.test', '1'); localStorage.removeItem('zweiDinge.test'); } catch (_) { canStore = false; }
    return emptyState();
  }
}
let S = loadState();

function save() {
  if (!canStore) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) { canStore = false; renderNotes(); }
}

const inCol = (c) => S.tasks.filter((t) => t.col === c)
  .sort((a, b) => (c === 'fertig' ? (b.doneAt || 0) - (a.doneAt || 0) : a.order - b.order));
const proj = (id) => S.projects.find((p) => p.id === id);
const goal = (id) => S.goals.find((g) => g.id === id);

function moveTask(id, col, idx) {
  const t = S.tasks.find((x) => x.id === id);
  if (!t) return false;
  if (col === 'arbeit' && t.col !== 'arbeit' && inCol('arbeit').length >= S.wip) {
    toast(`„Jetzt dran“ ist voll (${S.wip}/${S.wip}). Erst etwas abschließen oder zurücklegen.`);
    return false;
  }
  if (col === 'fertig' && t.col !== 'fertig') t.doneAt = Date.now();
  if (col !== 'fertig') t.doneAt = null;
  t.done = col === 'fertig';
  const list = inCol(col).filter((x) => x.id !== id);
  idx = idx == null ? list.length : Math.max(0, Math.min(idx, list.length));
  list.splice(idx, 0, t);
  t.col = col;
  list.forEach((x, i) => { x.order = i; });
  save();
  render();
  return true;
}

function addTask(text, col, project = null) {
  text = text.trim();
  if (!text) return false;
  S.tasks.push({ id: uid(), text: text.slice(0, 200), col, order: inCol(col).length, project, note: '', waitFor: '',
    done: false, createdAt: Date.now(), doneAt: null });
  save();
  render();
  return true;
}

// ---------- Darstellung ----------
let tab = 'jetzt';
let showDone = false;

function applyTheme() {
  const r = document.documentElement;
  if (S.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', S.theme);
}

const ICON = {
  grip: '<svg viewBox="0 0 12 20"><circle cx="3" cy="4" r="1.6"/><circle cx="9" cy="4" r="1.6"/><circle cx="3" cy="10" r="1.6"/><circle cx="9" cy="10" r="1.6"/><circle cx="3" cy="16" r="1.6"/><circle cx="9" cy="16" r="1.6"/></svg>',
  done: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10-6.5z" fill="currentColor" stroke="none"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
};

function quickAction(t) {
  switch (t.col) {
    case 'arbeit': return `<button class="qa" data-done="${t.id}" aria-label="Erledigt">${ICON.done}</button>`;
    case 'woche': return `<button class="qa" data-start="${t.id}" aria-label="Jetzt anfangen">${ICON.play}</button>`;
    case 'wartet': return `<button class="qa" data-start="${t.id}" aria-label="Jetzt anfangen">${ICON.play}</button>`;
    case 'backlog': return `<button class="qa" data-next="${t.id}" aria-label="Nach „Als Nächstes“">${ICON.up}</button>`;
    case 'fertig': return `<button class="qa" data-reopen="${t.id}" aria-label="Wieder öffnen">${ICON.undo}</button>`;
    default: return '';
  }
}

function cardHtml(t) {
  const p = proj(t.project);
  const g = p && goal(p.goalId);
  const meta = [
    t.col === 'wartet' && t.waitFor ? 'Wartet auf: ' + esc(t.waitFor) : '',
    p ? esc(p.name) + (g ? ' · ' + esc(g.name) : '') : '',
    t.note ? 'Notiz' : '',
  ].filter(Boolean).join(' · ');
  return `<div class="card" data-id="${t.id}"><button class="grip" data-grip="${t.id}" aria-label="Ziehen zum Verschieben">${ICON.grip}</button>`
    + `<button class="cb" data-open="${t.id}">${esc(t.text)}${meta ? `<small>${meta}</small>` : ''}</button>${quickAction(t)}</div>`;
}

function section(col, title, body, extra = '', count = null) {
  const items = inCol(col);
  const n = count ?? String(items.length);
  return `<section class="sec s-${col}" data-col="${col}"><header><h2>${title}</h2><span class="n">${n}</span></header>`
    + `<div class="list" data-list="${col}">${body}</div>${extra}</section>`;
}

const addForm = (col, ph, cls = '') => `<form class="add ${cls}" data-add="${col}"><input placeholder="${ph}" maxlength="200" aria-label="${ph}" enterkeyhint="done"><button aria-label="Hinzufügen">${ICON.plus}</button></form>`;

function renderJetzt() {
  const a = inCol('arbeit');
  let slots = '';
  for (let i = a.length; i < S.wip; i++) {
    slots += `<button class="slot" data-pull>${ICON.plus}<div>Freier Platz<span>Antippen und nächste Aufgabe holen</span></div></button>`;
  }
  const over = a.length > S.wip;
  const w = inCol('woche');
  const wt = inCol('wartet');
  return section('arbeit', 'Jetzt dran', a.map(cardHtml).join('') + slots, '', `${over ? 'über Limit · ' : ''}${a.length} / ${S.wip}`).replace('class="sec s-arbeit"', `class="sec s-arbeit${over ? ' over' : ''}"`)
    + section('woche', 'Als Nächstes', w.map(cardHtml).join(''),
      (w.length ? '' : '<p class="hint">Was du dir für die nächsten Tage vornimmst.</p>') + addForm('woche', 'Neue Aufgabe …'))
    + section('wartet', 'Wartet auf …', wt.map(cardHtml).join(''),
      wt.length ? '' : '<p class="hint">Zieh eine Aufgabe hierher, wenn du auf jemanden wartest.</p>');
}

function renderSammeln() {
  const b = inCol('backlog');
  const f = inCol('fertig');
  const shown = f.slice(0, 50);
  const doneBody = showDone ? shown.map(cardHtml).join('') + (f.length > 50 ? `<p class="hint">… und ${f.length - 50} ältere</p>` : '') : '';
  return addForm('backlog', 'Idee oder Aufgabe sammeln …', 'top-add')
    + section('backlog', 'Sammelliste', b.map(cardHtml).join(''),
      b.length ? '' : '<p class="hint">Alles, was irgendwann dran ist. Mit dem Pfeil kommt es nach „Als Nächstes“.</p>')
    + `<section class="sec s-fertig" data-col="fertig"><header><button class="toggle" id="toggle-done" aria-expanded="${showDone}"><span class="chev">›</span> Erledigt</button><span class="n">${f.length}</span></header>`
    + `<div class="list" data-list="fertig">${doneBody}</div>${showDone && f.length ? '<button class="link" data-clear>Erledigte entfernen</button>' : ''}</section>`;
}

function renderZiele() {
  const stats = (pid) => {
    const ts = S.tasks.filter((t) => t.project === pid);
    return { all: ts.length, done: ts.filter((t) => t.col === 'fertig').length,
      open: ts.filter((t) => t.col !== 'fertig').sort((x, y) => COL_IDS.indexOf(y.col) - COL_IDS.indexOf(x.col)) };
  };
  let h = '<div class="legend"><span><i style="background:var(--em)"></i>Ziel · langfristig</span><span><i style="background:var(--ink)"></i>Projekt · mittelfristig</span><span><i style="background:var(--mute)"></i>Schritt · kurzfristig, landet in der Sammelliste</span></div>';
  if (!S.goals.length) h += '<div class="empty-box">Noch keine Ziele. Leg ein langfristiges Ziel an, teile es in Projekte und die Projekte in konkrete Schritte.</div>';
  h += S.goals.map((g) => {
    const ps = S.projects.filter((p) => p.goalId === g.id);
    const ss = ps.map((p) => stats(p.id));
    const all = ss.reduce((a, s) => a + s.all, 0);
    const done = ss.reduce((a, s) => a + s.done, 0);
    const pct = all ? Math.round((done / all) * 100) : 0;
    return `<article class="goal"><header><button data-egoal="${g.id}">${esc(g.name)}</button><span>${all ? pct + ' %' : 'noch leer'}</span></header><div class="bar"><i style="width:${pct}%"></i></div><div class="gb">`
      + ps.map((p, i) => {
        const s = ss[i];
        return `<div class="proj"><div class="prow"><button data-eproj="${p.id}">${esc(p.name)}</button><span>${s.done} / ${s.all} erledigt</span></div>`
          + (s.open.length
            ? `<ul class="steps">${s.open.map((t) => `<li><span class="chip ${t.col}">${(COLS.find((c) => c.id === t.col) || {}).short}</span><button data-open="${t.id}">${esc(t.text)}</button></li>`).join('')}</ul>`
            : `<p class="hint">${s.all ? 'Alle Schritte erledigt.' : 'Noch keine Schritte.'} Was ist der nächste?</p>`)
          + `<form class="add" data-astep="${p.id}"><input placeholder="Nächster Schritt …" maxlength="200" aria-label="Neuer Schritt für ${esc(p.name)}"><button aria-label="Schritt hinzufügen">${ICON.plus}</button></form></div>`;
      }).join('')
      + `<button class="btn" style="margin-top:12px" data-aproj="${g.id}">+ Projekt</button></div></article>`;
  }).join('');
  h += '<button class="btn pri" data-act="agoal">+ Ziel</button>';
  return h;
}

function renderStatus() {
  const a = inCol('arbeit').length;
  const free = S.wip - a;
  $('#status').innerHTML = a > S.wip
    ? `<b>${a} Aufgaben</b> dran, Limit ist ${S.wip}. Leg etwas zurück.`
    : free > 0
      ? `<b>${a} von ${S.wip}</b> Plätzen belegt. ${free === 1 ? 'Ein Platz' : free + ' Plätze'} frei.`
      : `<b>${a} von ${S.wip}</b> belegt. Erst fertig machen, dann Neues.`;
}

function renderNotes() {
  const out = [];
  if (!canStore) out.push('<div class="note">Dieser Browser lässt kein Speichern zu. Änderungen gehen beim Schließen verloren – sichere über <button data-act="settings">Backup</button>.</div>');
  else if (S.tasks.some((t) => Date.now() - t.createdAt > 3 * 864e5) && (!S.lastBackup || Date.now() - S.lastBackup > 14 * 864e5)) {
    out.push(`<div class="note">Letztes Backup: ${fmtDate(S.lastBackup)}. Deine Aufgaben liegen nur auf diesem Handy. <button data-act="backup">Jetzt sichern</button></div>`);
  }
  $('#notes').innerHTML = out.join('');
}

function renderTabs() {
  const counts = { jetzt: `${inCol('arbeit').length}/${S.wip}`, sammeln: String(inCol('backlog').length), ziele: String(S.goals.length) };
  $('#tabs').innerHTML = TABS.map((t) => `<button data-tab="${t.id}" class="${tab === t.id ? 'on' : ''}" aria-current="${tab === t.id}"><b>${counts[t.id]}</b>${t.label}</button>`).join('');
}

function render() {
  renderStatus();
  renderNotes();
  renderTabs();
  $('#view').innerHTML = tab === 'jetzt' ? renderJetzt() : tab === 'sammeln' ? renderSammeln() : renderZiele();
}

// ---------- Hinweis unten ----------
let toastTimer;
function toast(msg, btn, fn) {
  $('#toast-msg').textContent = msg;
  const b = $('#toast-btn');
  b.hidden = !btn;
  b.textContent = btn || '';
  b.onclick = () => { if (fn) fn(); $('#toast').classList.remove('on'); };
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), btn ? 6000 : 3200);
}

// ---------- Blätter (Dialoge) ----------
function openSheet(html, mount) {
  $('#panel').innerHTML = html;
  $('#sheet').classList.add('open');
  if (mount) mount($('#panel'));
  const f = $('#panel [autofocus]');
  if (f) f.focus(); // sofort, sonst öffnet iOS die Tastatur nicht
}
function closeSheet() { $('#sheet').classList.remove('open'); $('#panel').innerHTML = ''; }
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' || e.target.closest('[data-close]')) closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

const projOptions = (sel) => '<option value="">Kein Projekt</option>'
  + S.goals.map((g) => `<optgroup label="${esc(g.name)}">${S.projects.filter((p) => p.goalId === g.id).map((p) => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');

function editTask(id) {
  const t = S.tasks.find((x) => x.id === id);
  if (!t) return;
  openSheet(`<h3>Aufgabe</h3>
    <label>Titel<input id="e-text" maxlength="200" value="${esc(t.text)}"></label>
    <label>Gehört zu<select id="e-proj">${projOptions(t.project)}</select></label>
    <label>Wartet auf<input id="e-wait" maxlength="120" placeholder="z. B. Rückruf vom Schreiner" value="${esc(t.waitFor)}"></label>
    <label>Notiz<textarea id="e-note" rows="3" maxlength="2000">${esc(t.note)}</textarea></label>
    <div><p class="hint" style="margin-bottom:6px">Verschieben nach</p><div class="mv">${COLS.map((c) => `<button data-mv="${c.id}" aria-current="${c.id === t.col}">${c.label}</button>`).join('')}</div></div>
    <div class="row end"><button class="btn bad" id="e-del">Löschen</button><div class="row"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="e-save">Speichern</button></div></div>`, (p) => {
    const commit = () => {
      t.text = $('#e-text', p).value.trim().slice(0, 200) || t.text;
      t.project = $('#e-proj', p).value || null;
      t.waitFor = $('#e-wait', p).value.trim();
      t.note = $('#e-note', p).value;
      save();
    };
    $('#e-save', p).onclick = () => { commit(); closeSheet(); render(); };
    p.querySelectorAll('[data-mv]').forEach((b) => { b.onclick = () => { commit(); if (moveTask(id, b.dataset.mv)) { closeSheet(); toast(`Verschoben nach „${colLabel(b.dataset.mv)}“.`); } }; });
    $('#e-del', p).onclick = () => {
      const i = S.tasks.indexOf(t);
      S.tasks.splice(i, 1); save(); closeSheet(); render();
      toast('Aufgabe gelöscht.', 'Rückgängig', () => { S.tasks.splice(i, 0, t); save(); render(); });
    };
  });
}

function nameSheet(title, val, onSave, onDel, hint) {
  openSheet(`<h3>${title}</h3>${hint ? `<p class="hint">${hint}</p>` : ''}<label>Name<input id="n-val" maxlength="120" value="${esc(val || '')}" autofocus></label>
    <div class="row end">${onDel ? '<button class="btn bad" id="n-del">Löschen</button>' : '<span></span>'}<div class="row"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="n-ok">Speichern</button></div></div>`, (p) => {
    const ok = () => { const v = $('#n-val', p).value.trim(); if (!v) return; onSave(v.slice(0, 120)); save(); closeSheet(); render(); };
    $('#n-ok', p).onclick = ok;
    $('#n-val', p).onkeydown = (e) => { if (e.key === 'Enter') ok(); };
    if (onDel) {
      let armed = false;
      $('#n-del', p).onclick = (e) => {
        if (!armed) { armed = true; e.target.textContent = 'Wirklich löschen?'; return; }
        onDel(); save(); closeSheet(); render();
      };
    }
  });
}

function pullSheet() {
  const w = inCol('woche');
  const b = inCol('backlog');
  const src = w.length ? w : b;
  openSheet(`<h3>Was nimmst du dir jetzt vor?</h3><p class="hint">${w.length ? 'Aus „Als Nächstes“' : b.length ? '„Als Nächstes“ ist leer – hier aus der Sammelliste' : 'Noch keine Aufgaben. Schreib unten bei „Als Nächstes“ eine hinein.'}</p>
    <div class="pick">${src.map((t) => `<button data-p="${t.id}">${esc(t.text)}</button>`).join('')}</div><div class="row end"><span></span><button class="btn" data-close>Schließen</button></div>`, (p) => {
    p.querySelectorAll('[data-p]').forEach((x) => { x.onclick = () => { if (moveTask(x.dataset.p, 'arbeit')) closeSheet(); }; });
  });
}

// ---------- Backup ----------
function backupText() { return JSON.stringify({ app: 'zwei-dinge', v: 1, exported: new Date().toISOString(), data: S }, null, 1); }

function downloadBackup() {
  const blob = new Blob([backupText()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `zwei-dinge-backup-${today()}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  S.lastBackup = Date.now();
  save();
  renderNotes();
  toast('Backup gespeichert (Ordner „Downloads“).');
}

function settingsSheet() {
  openSheet(`<h3>Einstellungen</h3>
    <div><p class="hint" style="margin-bottom:6px">Plätze in „Jetzt dran“</p><div class="step"><button id="s-minus" aria-label="Weniger">−</button><output id="s-wip">${S.wip}</output><button id="s-plus" aria-label="Mehr">+</button></div></div>
    <div><p class="hint" style="margin-bottom:6px">Darstellung</p><div class="seg" role="group" aria-label="Darstellung">${[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, l]) => `<button data-th="${k}" aria-pressed="${S.theme === k}">${l}</button>`).join('')}</div></div>
    <div><p class="hint" style="margin-bottom:8px">Deine Daten liegen nur auf diesem Gerät. Letztes Backup: <b>${fmtDate(S.lastBackup)}</b>.</p>
      <div class="row"><button class="btn pri" id="b-save">Backup speichern</button><button class="btn" id="b-load">Backup laden</button></div></div>
    <div class="row end"><button class="btn bad" id="b-wipe">Alles löschen</button><button class="btn" data-close>Fertig</button></div>`, (p) => {
    const setW = (d) => { S.wip = clampWip(S.wip + d); $('#s-wip', p).textContent = S.wip; save(); render(); };
    $('#s-minus', p).onclick = () => setW(-1);
    $('#s-plus', p).onclick = () => setW(1);
    p.querySelectorAll('[data-th]').forEach((b) => { b.onclick = () => { S.theme = b.dataset.th; save(); applyTheme(); p.querySelectorAll('[data-th]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }; });
    $('#b-save', p).onclick = downloadBackup;
    $('#b-load', p).onclick = () => { $('#import-file').value = ''; $('#import-file').click(); };
    let armed = false;
    $('#b-wipe', p).onclick = (e) => {
      if (!armed) { armed = true; e.target.textContent = 'Wirklich alles löschen?'; return; }
      S = { ...emptyState(), wip: S.wip, theme: S.theme };
      save(); closeSheet(); render(); toast('Alles gelöscht.');
    };
  });
}

$('#import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  let d;
  try { d = normalize(JSON.parse(await f.text())); } catch (err) { toast('Das ist keine gültige Backup-Datei.'); return; }
  openSheet(`<h3>Backup laden?</h3><p class="hint">Die Datei enthält ${d.tasks.length} Aufgaben, ${d.goals.length} Ziele und ${d.projects.length} Projekte. Sie ersetzt alles, was jetzt hier steht.</p>
    <div class="row end"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="i-ok">Ersetzen</button></div>`, (p) => {
    $('#i-ok', p).onclick = () => { S = { ...d, lastBackup: Date.now() }; save(); applyTheme(); closeSheet(); render(); toast('Backup geladen.'); };
  });
});

// ---------- Tippen ----------
document.addEventListener('click', (e) => {
  if (dragJustEnded) return;
  const el = e.target.closest('button');
  if (!el || el.closest('#panel') || el.id === 'toast-btn') return;
  const d = el.dataset;
  if (d.open) editTask(d.open);
  else if (d.done) { moveTask(d.done, 'fertig'); toast('Erledigt. Ein Platz ist frei.', 'Rückgängig', () => moveTask(d.done, 'arbeit')); }
  else if (d.start) moveTask(d.start, 'arbeit');
  else if (d.next) { if (moveTask(d.next, 'woche')) toast('Liegt jetzt bei „Als Nächstes“.'); }
  else if (d.reopen) { if (moveTask(d.reopen, 'woche')) toast('Wieder bei „Als Nächstes“.'); }
  else if ('pull' in d) pullSheet();
  else if (d.tab) { tab = d.tab; render(); scrollTo({ top: 0 }); }
  else if (el.id === 'toggle-done') { showDone = !showDone; render(); }
  else if (el.id === 'btn-settings') settingsSheet();
  else if ('clear' in d) {
    const done = S.tasks.filter((t) => t.col === 'fertig');
    S.tasks = S.tasks.filter((t) => t.col !== 'fertig');
    save(); render();
    toast(`${done.length} erledigte entfernt.`, 'Rückgängig', () => { S.tasks.push(...done); save(); render(); });
  } else if (d.egoal) {
    const g = goal(d.egoal);
    nameSheet('Ziel bearbeiten', g.name, (v) => { g.name = v; }, () => {
      const pids = S.projects.filter((p) => p.goalId === g.id).map((p) => p.id);
      S.tasks.forEach((t) => { if (pids.includes(t.project)) t.project = null; });
      S.projects = S.projects.filter((p) => p.goalId !== g.id);
      S.goals = S.goals.filter((x) => x !== g);
    }, 'Beim Löschen bleiben die Aufgaben erhalten, nur die Zuordnung verschwindet.');
  } else if (d.eproj) {
    const p = proj(d.eproj);
    nameSheet('Projekt bearbeiten', p.name, (v) => { p.name = v; }, () => {
      S.tasks.forEach((t) => { if (t.project === p.id) t.project = null; });
      S.projects = S.projects.filter((x) => x !== p);
    }, 'Beim Löschen bleiben die Aufgaben erhalten.');
  } else if (d.aproj) nameSheet('Neues Projekt', '', (v) => S.projects.push({ id: uid(), name: v, goalId: d.aproj }), null, 'Ein Projekt dauert ein paar Wochen und hat ein klares Ende.');
  else if (d.act === 'agoal') nameSheet('Neues Ziel', '', (v) => S.goals.push({ id: uid(), name: v }), null, 'Etwas Langfristiges, das du in Monaten oder Jahren erreichen willst.');
  else if (d.act === 'backup') downloadBackup();
  else if (d.act === 'settings') settingsSheet();
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const i = f.querySelector('input');
  // gleich nach dem Neuzeichnen wieder ins Feld, damit die Tastatur offen bleibt
  const refocus = (sel) => { const n = $(sel); if (n) n.focus(); };
  if (f.dataset.add) { if (addTask(i.value, f.dataset.add)) refocus(`[data-add="${f.dataset.add}"] input`); }
  if (f.dataset.astep) { if (addTask(i.value, 'backlog', f.dataset.astep)) { toast('Schritt liegt jetzt in der Sammelliste.'); refocus(`[data-astep="${f.dataset.astep}"] input`); } }
});

// ---------- Ziehen (Finger und Maus) ----------
let drag = null;
let dragJustEnded = false;
const ph = document.createElement('div');
ph.className = 'ph';

document.addEventListener('pointerdown', (e) => {
  const g = e.target.closest('[data-grip]');
  if (!g || e.button > 0) return;
  e.preventDefault();
  const card = g.closest('.card');
  const r = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.classList.add('ghost');
  ghost.style.width = r.width + 'px';
  ghost.style.left = r.left + 'px';
  ghost.style.top = r.top + 'px';
  drag = { id: g.dataset.grip, card, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, target: null, idx: null, moved: false, x0: e.clientX, y0: e.clientY };
  try { g.setPointerCapture(e.pointerId); } catch (_) { /* egal */ }
});

function clearHot() { document.querySelectorAll('.hot').forEach((x) => x.classList.remove('hot')); }

document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    drag.moved = true;
    document.body.appendChild(drag.ghost);
    document.body.classList.add('is-dragging');
    drag.card.classList.add('dragging');
  }
  drag.ghost.style.left = (e.clientX - drag.dx) + 'px';
  drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
  if (e.clientY < 70) scrollBy(0, -14); else if (e.clientY > innerHeight - 120) scrollBy(0, 14);
  clearHot();
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const tabEl = el && el.closest('[data-tab]');
  const secEl = el && el.closest('[data-col]');
  if (tabEl) {
    const t = TABS.find((x) => x.id === tabEl.dataset.tab);
    drag.target = t && t.drop;
    drag.idx = null;
    ph.remove();
    if (drag.target) tabEl.classList.add('hot');
  } else if (secEl) {
    drag.target = secEl.dataset.col;
    secEl.classList.add('hot');
    const list = secEl.querySelector('.list');
    const cards = [...list.querySelectorAll('.card')].filter((c) => c !== drag.card);
    let i = cards.findIndex((c) => { const b = c.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (i < 0) i = cards.length;
    drag.idx = i;
    if (drag.target === 'fertig') ph.remove();
    else if (cards[i]) list.insertBefore(ph, cards[i]);
    else if (cards.length) cards[cards.length - 1].after(ph);
    else list.prepend(ph);
  } else {
    drag.target = null;
    ph.remove();
  }
});

function endDrag() {
  if (!drag) return;
  const d = drag;
  drag = null;
  d.ghost.remove();
  d.card.classList.remove('dragging');
  document.body.classList.remove('is-dragging');
  ph.remove();
  clearHot();
  if (d.moved) {
    dragJustEnded = true;
    setTimeout(() => { dragJustEnded = false; }, 60);
    if (d.target) {
      const from = S.tasks.find((x) => x.id === d.id).col;
      if (moveTask(d.id, d.target, d.idx) && from !== d.target) toast(`Nach „${colLabel(d.target)}“ verschoben.`);
    }
  } else editTask(d.id);
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

// ---------- Start ----------
applyTheme();
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.ready.then((r) => r.active && r.active.postMessage('cache')).catch(() => {});
  });
}
