/* Fitxa de la jugadora: la veu amb el seu enllaç (jugadora.html#codi) i hi pot posar la seva valoració de cada entrenament */
import { initializeApp, initializeFirestore, connectFirestoreEmulator, doc, setDoc, collection, onSnapshot } from './vendor/firebase.js';

const $view = document.getElementById('view');
const token = location.hash.slice(1).replace(/[^a-z0-9]/g, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('ca-ES');
const pct = v => v == null ? '–' : Math.round(v * 100) + '%';
const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
const fmtDate = iso => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ca-ES', { weekday: 'short', day: 'numeric', month: 'short' });
};
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}
const fail = msg => { $view.innerHTML = `<div class="empty">${msg}</div>`; };

let fitxa = null, own = {}, ownLoaded = false;
const saving = {};

function render() {
  if (!fitxa) return;
  const f = fitxa, s = f.stats || {}, t = f.teamStats || {};
  document.getElementById('team-name').textContent = f.team || 'El meu equip';
  document.title = `${f.name} · ${f.team || 'Bàsquet'}`;
  const activeTeam = (f.teamGoals || []).filter(g => !g.done), doneTeam = (f.teamGoals || []).filter(g => g.done);
  const active = (f.goals || []).filter(g => !g.done), done = (f.goals || []).filter(g => g.done);
  const goalRow = g => `<div class="goal"><div class="txt">${esc(g.text)}
      <div class="muted">${g.checked ? `${g.met}/${g.checked} entrenaments complert` : 'Encara sense registres'}</div></div>
      ${g.done ? '<span class="pill ok">Aconseguit ✓</span>' : ''}</div>`;
  const hist = f.hist || [];
  // Conserva el text que s'està escrivint si arriba una actualització
  const focused = document.activeElement?.dataset?.comment;
  const draft = focused ? document.activeElement.value : null;
  $view.innerHTML = `
    <div class="card">
      <div class="row"><div class="avatar">${esc(f.number || initials(f.name))}</div>
        <div><h2 style="margin:0">Hola, ${esc(f.name)}!</h2>${f.number ? `<div class="muted">Dorsal ${esc(f.number)}</div>` : ''}</div></div>
      <div class="stats">
        <div class="stat"><b>${num(s.rating)}</b><span>La teva valoració</span></div>
        <div class="stat"><b>${num(s.attitude)}</b><span>La teva actitud</span></div>
        <div class="stat"><b>${pct(s.goals)}</b><span>Objectius complerts</span></div>
      </div>
      <div class="stats">
        <div class="stat"><b>${num(t.rating)}</b><span>Valoració de l'equip</span></div>
        <div class="stat"><b>${num(t.attitude)}</b><span>Actitud de l'equip</span></div>
        <div class="stat"><b>${s.present ?? 0}/${s.total ?? 0}</b><span>Assistència</span></div>
      </div>
    </div>
    <div class="card">
      <h3>Objectius d'equip</h3>
      ${activeTeam.length ? activeTeam.map(g => `<div class="goal"><span class="txt">${esc(g.text)}</span></div>`).join('') : `<div class="muted">Encara no hi ha objectius d'equip.</div>`}
      ${doneTeam.length ? `<details style="margin-top:10px"><summary class="muted">Aconseguits (${doneTeam.length})</summary>
        ${doneTeam.map(g => `<div class="goal"><span class="txt">${esc(g.text)}</span><span class="pill ok">✓</span></div>`).join('')}</details>` : ''}
    </div>
    <div class="card">
      <h3>Els teus objectius</h3>
      ${active.length ? active.map(goalRow).join('') : `<div class="muted">Ara mateix no tens objectius individuals.</div>`}
      ${done.length ? `<details style="margin-top:10px"><summary class="muted">Aconseguits (${done.length})</summary>${done.map(goalRow).join('')}</details>` : ''}
    </div>
    <h2>Entrenaments</h2>
    ${hist.length === 0 ? `<div class="empty">Encara no hi ha entrenaments.</div>` : hist.map(h => {
      if (!h.present) return `<div class="card absent"><b>${esc(fmtDate(h.date))}</b><div class="muted">No hi vas ser.</div></div>`;
      const o = own[h.id] || {};
      return `<div class="card" id="t-${esc(h.id)}">
        <div class="row spread"><b>${esc(fmtDate(h.date))}</b></div>
        <div class="muted" style="margin:4px 0 10px">Entrenadora: valoració ${h.rating ?? '–'} · actitud ${h.attitude ?? '–'}${h.checked ? ` · objectius ${h.met}/${h.checked}` : ''}</div>
        <div class="scale-label"><span>Com t'ha anat a tu?</span><b>${o.rating ?? '–'}/10</b></div>
        <div class="scale" role="group">
          ${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
            `<button type="button" class="${o.rating === n ? 'on' : ''}" data-tid="${esc(h.id)}" data-v="${n}" aria-pressed="${o.rating === n}" ${ownLoaded ? '' : 'disabled'}>${n}</button>`).join('')}
        </div>
        <label class="field" style="margin:8px 0 0"><span>Comentari (opcional)</span>
          <textarea data-comment="${esc(h.id)}" maxlength="500" placeholder="Què t'ha anat bé? Què vols millorar?" ${ownLoaded ? '' : 'disabled'}>${esc(o.comment || '')}</textarea></label>
      </div>`;
    }).join('')}`;
  if (focused) {
    const el = $view.querySelector(`[data-comment="${CSS.escape(focused)}"]`);
    if (el) { el.value = draft; el.focus(); }
  }
}

if (!token || !window.FIREBASE_CONFIG) {
  fail('Aquest enllaç no és vàlid. Demana\'n un de nou a la teva entrenadora.');
} else {
  const app = initializeApp(window.FIREBASE_CONFIG);
  const fdb = initializeFirestore(app, {});
  if (/[?&]emu\b/.test(location.search)) connectFirestoreEmulator(fdb, '127.0.0.1', 8080);
  const ref = tid => doc(fdb, 'autovaloracions', token, 'entrenos', tid);

  async function saveOwn(tid, patch) {
    const next = { rating: own[tid]?.rating ?? null, comment: own[tid]?.comment ?? '', ...patch, at: new Date().toISOString() };
    own[tid] = next;
    render();
    saving[tid] = (saving[tid] || Promise.resolve()).then(() => setDoc(ref(tid), next))
      .then(() => toast('Desat'))
      .catch(e => { console.error(e); toast('No s\'ha pogut desar. Torna-ho a provar.'); });
  }

  const timer = setTimeout(() => { if (!fitxa) fail('No s\'ha pogut carregar. Comprova la connexió i torna-ho a provar.'); }, 10000);
  onSnapshot(doc(fdb, 'fitxes', token), snap => {
    clearTimeout(timer);
    if (!snap.exists()) { fitxa = null; fail('Aquest enllaç ja no funciona. Demana\'n un de nou a la teva entrenadora.'); return; }
    fitxa = snap.data(); render();
  }, e => { clearTimeout(timer); console.error(e); fail('Aquest enllaç no és vàlid. Demana\'n un de nou a la teva entrenadora.'); });
  onSnapshot(collection(fdb, 'autovaloracions', token, 'entrenos'), snap => {
    if (snap.metadata.hasPendingWrites) return;
    own = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
    ownLoaded = true; render();
  }, e => console.error(e));

  $view.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tid][data-v]');
    if (!b || b.disabled) return;
    const v = Number(b.dataset.v), tid = b.dataset.tid;
    saveOwn(tid, { rating: own[tid]?.rating === v ? null : v }); // tornar a prémer = treure
  });
  $view.addEventListener('change', ev => {
    const el = ev.target.closest('[data-comment]');
    if (el) saveOwn(el.dataset.comment, { comment: el.value.trim().slice(0, 500) });
  });
}
