/* Mi equipo · Baloncesto — app de una sola página, datos guardados en el navegador (localStorage) */
(() => {
  'use strict';

  const KEY = 'baloncesto-equipo-v1';
  const $view = document.getElementById('view');

  // ---------- Datos ----------
  const blank = () => ({ version: 1, team: 'El meu equip', teamGoals: [], players: [], trainings: [] });

  function load() {
    try {
      const raw = window.localStorage && localStorage.getItem(KEY);
      if (!raw) return blank();
      return Object.assign(blank(), JSON.parse(raw));
    } catch (e) {
      console.error(e);
      return blank();
    }
  }
  let db = load();
  // Guardado: siempre en este navegador; además en la nube (Firebase si está configurado,
  // o el espacio de datos de Claude cuando la app se abre como página de Claude).
  let cloud = null;              // { kind, set(path, data), del(path) }, o null
  let synced = {};               // 'colección/id' -> JSON guardado en la nube
  const queue = {};              // una escritura a la vez por documento
  let fbUser = null;             // usuaria de Firebase con la sesión iniciada
  let fbState = window.FIREBASE_CONFIG ? 'loading' : 'off'; // off | loading | signed-out | ok | denied | error
  let fbApi = null, fbAuth = null;
  const selfRatings = {};        // token -> { idEntreno: { rating, comment } }
  const selfSubs = {};           // token -> función para dejar de escuchar

  function cloudDocs() {
    const out = { 'meta/equipo': { team: db.team, teamGoals: db.teamGoals, version: db.version } };
    for (const p of db.players) out['players/' + p.id] = p;
    for (const t of db.trainings) out['trainings/' + t.id] = t;
    if (cloud?.kind === 'firebase') for (const p of db.players) if (p.token) out['fitxes/' + p.token] = fitxa(p);
    return out;
  }
  function write(path, data) {
    queue[path] = (queue[path] || Promise.resolve())
      .then(() => data == null ? cloud.del(path) : cloud.set(path, data))
      .catch(e => { console.error(e); delete synced[path]; toast('No s\'ha pogut desar al núvol'); });
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* sin almacenamiento local */ }
    if (!cloud) return;
    const now = cloudDocs();
    for (const [path, data] of Object.entries(now)) {
      const json = JSON.stringify(data);
      if (synced[path] !== json) { synced[path] = json; write(path, JSON.parse(json)); }
    }
    for (const path of Object.keys(synced)) if (!(path in now)) { delete synced[path]; write(path, null); }
    watchSelfRatings();
  }

  // Carga lo guardado en la nube. Si está vacía, sube lo que hubiera en este navegador.
  function adopt(c, ps, ts, meta) {
    cloud = c;
    const empty = !meta && ps.length === 0 && ts.length === 0;
    if (empty) { save(); }
    else {
      db = Object.assign(blank(), {
        team: meta ? meta.team : db.team,
        teamGoals: meta ? structuredClone(meta.teamGoals || []) : db.teamGoals,
        players: ps.map(d => structuredClone(d)),
        trainings: ts.map(d => structuredClone(d))
      });
      synced = {};
      for (const [path, data] of Object.entries(cloudDocs())) synced[path] = JSON.stringify(data);
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* nada */ }
      save(); // publica las fichas de las jugadoras si han cambiado
    }
    document.body.classList.add('cloud');
    render();
  }

  async function connectClaude() {
    if (!window.claude?.use) return;
    let handle;
    try { handle = await window.claude.use('db'); } catch (e) { return; }
    if (!handle) return;
    try {
      const [ps, ts, meta] = await Promise.all([
        handle.collection('players').get(), handle.collection('trainings').get(), handle.doc('meta/equipo').get()
      ]);
      if (ps.metadata?.fromCache || ts.metadata?.fromCache) return; // sin respuesta fiable: seguimos en local
      adopt({ kind: 'claude', set: (p, d) => handle.doc(p).set(d), del: p => handle.doc(p).delete() },
        ps.docs.map(d => d.data()), ts.docs.map(d => d.data()), meta.exists ? meta.data() : null);
    } catch (e) {
      console.error(e);
    }
  }

  async function connectFirebase() {
    try {
      fbApi = await import('./vendor/firebase.js');
    } catch (e) { console.error(e); fbState = 'error'; render(); return; }
    const F = fbApi;
    const app = F.initializeApp(window.FIREBASE_CONFIG);
    fbAuth = F.getAuth(app);
    const fdb = F.initializeFirestore(app, {});
    if (/[?&]emu\b/.test(location.search)) {
      F.connectAuthEmulator(fbAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
      F.connectFirestoreEmulator(fdb, '127.0.0.1', 8080);
    }
    F.getRedirectResult(fbAuth).catch(e => console.error(e));
    const ref = path => F.doc(fdb, ...path.split('/'));
    const fbCloud = {
      kind: 'firebase', fdb,
      set: (p, d) => F.setDoc(ref(p), d),
      del: p => F.deleteDoc(ref(p))
    };
    F.onAuthStateChanged(fbAuth, async user => {
      fbUser = user;
      if (!user) { cloud = null; fbState = 'signed-out'; render(); return; }
      try {
        const [ps, ts, meta] = await Promise.all([
          F.getDocs(F.collection(fdb, 'players')), F.getDocs(F.collection(fdb, 'trainings')), F.getDoc(ref('meta/equipo'))
        ]);
        fbState = 'ok';
        adopt(fbCloud, ps.docs.map(d => d.data()), ts.docs.map(d => d.data()), meta.exists() ? meta.data() : null);
      } catch (e) {
        console.error(e);
        fbState = e.code === 'permission-denied' ? 'denied' : 'error';
        render();
      }
    });
  }

  async function signIn() {
    const F = fbApi, provider = new F.GoogleAuthProvider();
    try { await F.signInWithPopup(fbAuth, provider); }
    catch (e) {
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await F.signInWithRedirect(fbAuth, provider);
      else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') { console.error(e); toast('No s\'ha pogut iniciar la sessió'); }
    }
  }

  // Autovaloraciones que envían las jugadoras desde su enlace
  function watchSelfRatings() {
    if (cloud?.kind !== 'firebase') return;
    const F = fbApi, tokens = new Set(db.players.map(p => p.token).filter(Boolean));
    for (const tk of Object.keys(selfSubs)) if (!tokens.has(tk)) { selfSubs[tk](); delete selfSubs[tk]; delete selfRatings[tk]; }
    for (const tk of tokens) {
      if (selfSubs[tk]) continue;
      selfSubs[tk] = F.onSnapshot(F.collection(cloud.fdb, 'autovaloracions', tk, 'entrenos'), snap => {
        selfRatings[tk] = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
        const r = route();
        if ((r.name === 'jugadora' || r.name === 'entreno') && $panel.hidden) render();
      }, e => console.error(e));
    }
  }
  // Esborra les autovaloracions d'un enllaç (quan s'esborra la jugadora o se li canvia l'enllaç)
  function deleteSelfRatings(token) {
    if (cloud?.kind !== 'firebase' || !token) return;
    const F = fbApi, docs = Object.keys(selfRatings[token] || {});
    if (selfSubs[token]) { selfSubs[token](); delete selfSubs[token]; }
    delete selfRatings[token];
    for (const tid of docs) F.deleteDoc(F.doc(cloud.fdb, 'autovaloracions', token, 'entrenos', tid)).catch(e => console.error(e));
  }
  const selfOf = (p, tid) => (p.token && selfRatings[p.token]?.[tid]) || null;

  function connectCloud() { return window.FIREBASE_CONFIG ? connectFirebase() : connectClaude(); }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = iso => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('ca-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  };
  const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const num = v => v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('ca-ES');
  const pct = v => v == null ? '–' : Math.round(v * 100) + '%';

  const player = id => db.players.find(p => p.id === id);
  const training = id => db.trainings.find(t => t.id === id);
  const activeGoals = p => p.goals.filter(g => !g.archived);
  const sortedPlayers = () => [...db.players].sort((a, b) =>
    (Number(a.number) || 999) - (Number(b.number) || 999) || a.name.localeCompare(b.name, 'ca'));
  const sortedTrainings = () => [...db.trainings].sort((a, b) => b.date.localeCompare(a.date));

  function entry(t, pid) {
    if (!t.entries[pid]) t.entries[pid] = { present: true, rating: null, attitude: null, goals: {} };
    return t.entries[pid];
  }

  // Estadísticas de una jugadora a partir de todos los entrenos
  function statsFor(p) {
    const ratings = [], attitudes = [], hist = [];
    let present = 0, total = 0, met = 0, checked = 0;
    for (const t of sortedTrainings()) {
      const e = t.entries[p.id];
      total++;
      if (e && e.present === false) { hist.push({ t, e }); continue; }
      present++;
      if (!e) continue;
      if (e.rating != null) ratings.push(e.rating);
      if (e.attitude != null) attitudes.push(e.attitude);
      for (const v of Object.values(e.goals || {})) { if (v != null) { checked++; if (v) met++; } }
      hist.push({ t, e });
    }
    return {
      rating: avg(ratings), attitude: avg(attitudes),
      goals: checked ? met / checked : null, met, checked,
      attendance: total ? present / total : null, present, total, hist
    };
  }

  function goalStats(p, gid) {
    let met = 0, checked = 0;
    for (const t of db.trainings) {
      const v = t.entries[p.id]?.goals?.[gid];
      if (v != null) { checked++; if (v) met++; }
    }
    return { met, checked };
  }

  function teamStats() {
    const list = db.players.map(statsFor);
    const m = list.reduce((a, x) => a + x.met, 0), c = list.reduce((a, x) => a + x.checked, 0);
    return {
      rating: avg(list.map(x => x.rating).filter(v => v != null)),
      attitude: avg(list.map(x => x.attitude).filter(v => v != null)),
      goals: c ? m / c : null
    };
  }

  // Ficha que ve cada jugadora con su enlace: solo sus datos, las medias del equipo y los objetivos de equipo
  function fitxa(p) {
    const s = statsFor(p), team = teamStats();
    const r1 = v => v == null ? null : Math.round(v * 10) / 10;
    return {
      team: db.team, name: p.name, number: p.number || '',
      stats: { rating: r1(s.rating), attitude: r1(s.attitude), goals: s.goals == null ? null : Math.round(s.goals * 100) / 100, present: s.present, total: s.total },
      teamStats: { rating: r1(team.rating), attitude: r1(team.attitude) },
      teamGoals: (db.teamGoals || []).map(g => ({ text: g.text, done: !!g.archived })),
      goals: p.goals.map(g => ({ text: g.text, done: !!g.archived, ...goalStats(p, g.id) })),
      hist: s.hist.map(({ t, e }) => {
        const vals = Object.values(e.goals || {}).filter(v => v != null);
        return e.present === false ? { id: t.id, date: t.date, present: false }
          : { id: t.id, date: t.date, present: true, rating: e.rating ?? null, attitude: e.attitude ?? null, met: vals.filter(Boolean).length, checked: vals.length };
      })
    };
  }

  const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  const shareUrl = p => new URL('jugadora.html#' + p.token, location.href.split('#')[0]).href;

  // ---------- Utilidades de interfaz ----------
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  // Formularios y avisos: se muestran como una tarjeta en la propia página (no como ventana flotante),
  // para que el teclado del móvil no tape lo que se escribe.
  const $panel = document.getElementById('panel');
  function openPanel(html, onClick) {
    $panel.innerHTML = `<div class="card panel">${html}</div>`;
    $panel.onclick = onClick;
    $panel.hidden = false;
    $view.hidden = true;
    window.scrollTo(0, 0);
  }
  function closePanel() {
    $panel.hidden = true;
    $panel.innerHTML = '';
    $view.hidden = false;
  }

  function confirmDlg(text, okLabel = 'Esborra') {
    return new Promise(resolve => {
      openPanel(`
        <p>${esc(text)}</p>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-r="0">Cancel·la</button>
          <button type="button" class="btn primary" data-r="1">${esc(okLabel)}</button>
        </div>`, ev => {
        const b = ev.target.closest('[data-r]');
        if (!b) return;
        closePanel();
        resolve(b.dataset.r === '1');
      });
    });
  }

  function playerForm(p) {
    const isNew = !p;
    openPanel(`
      <form id="pf">
        <h2>${isNew ? 'Nova jugadora' : 'Edita la jugadora'}</h2>
        <label class="field"><span>Nom</span>
          <input type="text" name="name" required maxlength="60" value="${esc(p?.name)}" autocomplete="off" enterkeyhint="next"></label>
        <label class="field"><span>Dorsal (opcional)</span>
          <input type="number" name="number" min="0" max="99" inputmode="numeric" value="${esc(p?.number)}"></label>
        ${isNew ? `<label class="field"><span>Objectius individuals (un per línia, opcional)</span>
          <textarea name="goals" placeholder="Ex.: Millorar el tir lliure&#10;Comunicar més en defensa"></textarea></label>` : ''}
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-cancel>Cancel·la</button>
          <button type="submit" class="btn primary">${isNew ? 'Afegeix' : 'Desa'}</button>
        </div>
      </form>`, ev => { if (ev.target.closest('[data-cancel]')) closePanel(); });
    const form = document.getElementById('pf');
    form.onsubmit = ev => {
      ev.preventDefault();
      const f = new FormData(form);
      const name = String(f.get('name')).trim();
      if (!name) return;
      const number = String(f.get('number') || '').trim();
      if (isNew) {
        const goals = String(f.get('goals') || '').split('\n').map(s => s.trim()).filter(Boolean)
          .map(text => ({ id: uid(), text, archived: false }));
        db.players.push({ id: uid(), name, number, goals });
        toast('Jugadora afegida');
      } else {
        p.name = name; p.number = number;
        toast('Desat');
      }
      closePanel(); save(); render();
    };
    form.elements.name.focus();
  }

  const scale = (field, value, pid) => `
    <div class="scale" role="group">
      ${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
        `<button type="button" class="${value === n ? 'on' : ''}" data-act="set" data-field="${field}" data-pid="${pid}" data-v="${n}" aria-pressed="${value === n}">${n}</button>`).join('')}
    </div>`;

  // Objetivos de equipo: los crea la entrenadora y los ven todas las jugadoras
  function teamGoalsCard() {
    const goals = db.teamGoals || [];
    const active = goals.filter(g => !g.archived), done = goals.filter(g => g.archived);
    const row = g => `<div class="goal"><span class="txt">${esc(g.text)}</span>
        <button class="btn small" data-act="${g.archived ? 'unarchive' : 'archive'}-tgoal" data-gid="${g.id}">${g.archived ? 'Reactiva' : 'Aconseguit'}</button>
        <button class="btn small danger" data-act="del-tgoal" data-gid="${g.id}" aria-label="Esborra l'objectiu">🗑</button></div>`;
    return `<div class="card">
        <h3>Objectius d'equip</h3>
        ${active.length ? active.map(row).join('') : `<div class="muted">Encara no hi ha objectius d'equip.</div>`}
        <form class="row" id="tgoal-form" style="margin-top:10px">
          <input type="text" name="g" placeholder="Nou objectiu d'equip…" maxlength="120" autocomplete="off">
          <button class="btn primary">Afegeix</button>
        </form>
        ${done.length ? `<details style="margin-top:10px"><summary class="muted">Objectius aconseguits (${done.length})</summary>
          ${done.map(row).join('')}</details>` : ''}
      </div>`;
  }

  // Lo que la jugadora ha valorado ella misma desde su enlace
  function selfCard(p) {
    if (cloud?.kind !== 'firebase' || !p.token) return '';
    const own = selfRatings[p.token] || {};
    const rows = sortedTrainings().filter(t => own[t.id]?.rating != null || own[t.id]?.comment);
    const mine = avg(rows.map(t => own[t.id].rating).filter(v => v != null));
    return `<div class="card">
        <h3>Les seves autovaloracions</h3>
        ${rows.length === 0 ? `<div class="muted">Encara no ha valorat cap entrenament.</div>` : `
        <div class="muted" style="margin-bottom:6px">Mitjana que es posa ella: <b>${num(mine)}</b> · la teva: <b>${num(statsFor(p).rating)}</b></div>
        ${rows.map(t => {
          const o = own[t.id], e = t.entries[p.id];
          return `<div class="goal"><div class="txt"><b>${esc(fmtDate(t.date))}</b>
              ${o.comment ? `<div class="muted">«${esc(o.comment)}»</div>` : ''}</div>
            <span class="pill">Ella ${o.rating ?? '–'}</span><span class="pill">Tu ${e?.rating ?? '–'}</span></div>`;
        }).join('')}`}
      </div>`;
  }

  // Aviso para iniciar sesión cuando la app usa Firebase
  function cloudBanner() {
    const msg = {
      loading: 'Connectant amb el núvol…',
      'signed-out': 'Inicia la sessió amb Google per desar i veure les dades a qualsevol dispositiu.',
      denied: `Aquest compte (${esc(fbUser?.email || '')}) no té permís per gestionar l'equip.`,
      error: 'No s\'ha pogut connectar amb el núvol. Les dades es desen només en aquest dispositiu.'
    }[fbState];
    if (!msg) return '';
    return `<div class="card banner"><div>${msg}</div>
      ${fbState === 'signed-out' ? `<button class="btn primary" data-act="sign-in" style="margin-top:8px">Inicia la sessió amb Google</button>` : ''}
      ${fbState === 'denied' ? `<button class="btn" data-act="sign-out" style="margin-top:8px">Tanca la sessió</button>` : ''}</div>`;
  }

  // ---------- Vistas ----------
  const views = {
    entrenos() {
      const list = sortedTrainings();
      return `
        <div class="row spread"><h2>Entrenaments</h2>
          <button class="btn primary" data-act="new-training">+ Nou entrenament</button></div>
        ${db.players.length === 0 ? `<div class="card muted">Primer afegeix les teves jugadores a la pestanya <b>Jugadores</b>.</div>` : ''}
        ${list.length === 0 ? `<div class="empty">Encara no hi ha entrenaments.</div>` :
          list.map(t => {
            const present = db.players.filter(p => t.entries[p.id]?.present !== false).length;
            const rated = db.players.filter(p => t.entries[p.id]?.present !== false && t.entries[p.id]?.rating != null).length;
            return `<div class="card clickable" data-go="#/entreno/${t.id}">
              <div class="row spread"><b>${esc(fmtDate(t.date))}</b>
                <span class="pill ${rated && rated === present ? 'ok' : ''}">${rated}/${present} valorades</span></div>
              ${t.note ? `<div class="muted" style="margin-top:4px">${esc(t.note)}</div>` : ''}
            </div>`;
          }).join('')}`;
    },

    entreno(id) {
      const t = training(id);
      if (!t) return `<div class="empty">Aquest entrenament no existeix.</div>`;
      const players = sortedPlayers();
      return `
        <div class="row spread"><button class="btn small" data-go="#/entrenos">← Entrenaments</button>
          <button class="btn small danger" data-act="del-training" data-id="${t.id}">Esborra l'entrenament</button></div>
        <div class="card" style="margin-top:12px">
          <label class="field"><span>Data</span>
            <input type="date" data-tfield="date" value="${esc(t.date)}"></label>
          <label class="field" style="margin:0"><span>Notes de l'entrenament (opcional)</span>
            <textarea data-tfield="note" placeholder="Què s'ha treballat, incidències…">${esc(t.note)}</textarea></label>
        </div>
        ${players.length === 0 ? `<div class="empty">No hi ha jugadores. Afegeix-les a la pestanya Jugadores.</div>` : ''}
        ${players.map(p => {
          const e = entry(t, p.id);
          const goals = p.goals.filter(g => !g.archived || e.goals[g.id] != null);
          return `<div class="card ${e.present ? '' : 'absent'}" id="p-${p.id}">
            <div class="row spread">
              <div class="row grow"><div class="avatar">${esc(p.number || initials(p.name))}</div><b class="grow">${esc(p.name)}</b></div>
              <label class="switch"><input type="checkbox" data-act="present" data-pid="${p.id}" ${e.present ? 'checked' : ''}> Hi és</label>
            </div>
            ${e.present ? `
              <div style="margin-top:12px">
                <div class="scale-label"><span>Valoració de l'entrenament${selfOf(p, t.id)?.rating != null ? ` <span class="pill">Ella s'ha posat ${selfOf(p, t.id).rating}</span>` : ''}</span><b>${e.rating ?? '–'}/10</b></div>
                ${scale('rating', e.rating, p.id)}
                <div class="scale-label"><span>Actitud</span><b>${e.attitude ?? '–'}/10</b></div>
                ${scale('attitude', e.attitude, p.id)}
                <h3 style="margin-top:6px">Objectius</h3>
                ${goals.length === 0 ? `<div class="muted">Sense objectius. Els pots afegir a la seva fitxa.</div>` :
                  goals.map(g => {
                    const v = e.goals[g.id];
                    return `<div class="goal"><span class="txt">${esc(g.text)}</span>
                      <span class="tri">
                        <button type="button" class="yes ${v === true ? 'on' : ''}" data-act="goal" data-pid="${p.id}" data-gid="${g.id}" data-v="1" aria-label="Complert">✓</button>
                        <button type="button" class="no ${v === false ? 'on' : ''}" data-act="goal" data-pid="${p.id}" data-gid="${g.id}" data-v="0" aria-label="No complert">✗</button>
                      </span></div>`;
                  }).join('')}
              </div>` : `<div class="muted" style="margin-top:6px">No ha vingut a aquest entrenament.</div>`}
          </div>`;
        }).join('')}`;
    },

    jugadoras() {
      const list = sortedPlayers();
      return `
        <div class="row spread"><h2>Jugadores</h2>
          <button class="btn primary" data-act="new-player">+ Afegeix</button></div>
        ${list.length === 0 ? `<div class="empty">Encara no hi ha jugadores.<br>Prem <b>+ Afegeix</b> per començar.</div>` :
          list.map(p => {
            const s = statsFor(p);
            return `<div class="card clickable row" data-go="#/jugadora/${p.id}">
              <div class="avatar">${esc(p.number || initials(p.name))}</div>
              <div class="grow"><b>${esc(p.name)}</b>
                <div class="muted">${activeGoals(p).length} objectius · mitjana ${num(s.rating)} · actitud ${num(s.attitude)}</div></div>
              <span class="muted">›</span>
            </div>`;
          }).join('')}`;
    },

    jugadora(id) {
      const p = player(id);
      if (!p) return `<div class="empty">Aquesta jugadora no existeix.</div>`;
      const s = statsFor(p);
      const active = activeGoals(p), archived = p.goals.filter(g => g.archived);
      const goalRow = g => {
        const gs = goalStats(p, g.id);
        return `<div class="goal"><div class="txt">${esc(g.text)}
            <div class="muted">${gs.checked ? `${gs.met}/${gs.checked} complert` : 'Sense registres'}</div></div>
          <button class="btn small" data-act="${g.archived ? 'unarchive' : 'archive'}-goal" data-gid="${g.id}">${g.archived ? 'Reactiva' : 'Aconseguit'}</button>
          ${gs.checked === 0 ? `<button class="btn small danger" data-act="del-goal" data-gid="${g.id}" aria-label="Esborra l'objectiu">🗑</button>` : ''}
        </div>`;
      };
      return `
        <div class="row spread"><button class="btn small" data-go="#/jugadoras">← Jugadores</button>
          <div class="row"><button class="btn small" data-act="edit-player" data-id="${p.id}">Edita</button>
          <button class="btn small danger" data-act="del-player" data-id="${p.id}">Esborra</button></div></div>
        <div class="card" style="margin-top:12px">
          <div class="row"><div class="avatar">${esc(p.number || initials(p.name))}</div>
            <div><h2 style="margin:0">${esc(p.name)}</h2>${p.number ? `<div class="muted">Dorsal ${esc(p.number)}</div>` : ''}</div></div>
          <div class="stats">
            <div class="stat"><b>${num(s.rating)}</b><span>Valoració mitjana</span></div>
            <div class="stat"><b>${num(s.attitude)}</b><span>Actitud mitjana</span></div>
            <div class="stat"><b>${pct(s.goals)}</b><span>Objectius complerts</span></div>
          </div>
          <div class="muted" style="margin-top:8px">Assistència: ${s.present}/${s.total} entrenaments</div>
        </div>
        ${cloud?.kind === 'firebase' ? `<div class="card">
          <h3>Enllaç de la jugadora</h3>
          <p class="muted">${p.token ? 'Amb aquest enllaç veu les seves dades, les mitjanes i els objectius de l\'equip, i pot posar la seva valoració de cada entrenament.' : 'Crea un enllaç perquè vegi les seves dades i pugui valorar els entrenaments. No cal que tingui cap compte.'}</p>
          <div class="row wrap"><button class="btn primary" data-act="share" data-id="${p.id}">🔗 ${p.token ? 'Comparteix l\'enllaç' : 'Crea i comparteix l\'enllaç'}</button>
          ${p.token ? `<button class="btn small" data-act="new-token" data-id="${p.id}">Canvia l'enllaç</button>` : ''}</div>
        </div>` : ''}
        ${selfCard(p)}
        <div class="card">
          <h3>Objectius individuals</h3>
          ${active.length ? active.map(goalRow).join('') : `<div class="muted">Sense objectius actius.</div>`}
          <form class="row" id="goal-form" style="margin-top:10px">
            <input type="text" name="g" placeholder="Nou objectiu…" maxlength="120" autocomplete="off">
            <button class="btn primary">Afegeix</button>
          </form>
          ${archived.length ? `<details style="margin-top:10px"><summary class="muted">Objectius anteriors (${archived.length})</summary>
            ${archived.map(goalRow).join('')}</details>` : ''}
        </div>
        <div class="card">
          <h3>Historial</h3>
          ${s.hist.length === 0 ? `<div class="muted">Encara no hi ha entrenaments.</div>` : `
          <table class="history"><thead><tr><th>Data</th><th>Valor.</th><th>Actitud</th><th>Objectius</th>${p.token ? '<th>Ella</th>' : ''}</tr></thead><tbody>
            ${s.hist.map(({ t, e }) => {
              const own = p.token ? `<td>${selfOf(p, t.id)?.rating ?? '–'}</td>` : '';
              if (e.present === false) return `<tr><td><a href="#/entreno/${t.id}">${esc(fmtDate(t.date))}</a></td><td colspan="3" class="muted">No va venir</td>${own}</tr>`;
              const vals = Object.values(e.goals || {}).filter(v => v != null);
              return `<tr><td><a href="#/entreno/${t.id}">${esc(fmtDate(t.date))}</a></td>
                <td>${e.rating ?? '–'}</td><td>${e.attitude ?? '–'}</td>
                <td>${vals.length ? `${vals.filter(Boolean).length}/${vals.length}` : '–'}</td>${own}</tr>`;
            }).join('')}
          </tbody></table>`}
        </div>`;
    },

    resumen() {
      const list = sortedPlayers().map(p => ({ p, s: statsFor(p) }));
      if (!list.length) return `<h2>Resum</h2>${teamGoalsCard()}<div class="empty">Afegeix jugadores i entrenaments per veure el resum.</div>`;
      const team = teamStats();
      return `
        <h2>Resum de l'equip</h2>
        <div class="card">
          <div class="muted">${db.trainings.length} entrenaments registrats</div>
          <div class="stats">
            <div class="stat"><b>${num(team.rating)}</b><span>Valoració mitjana</span></div>
            <div class="stat"><b>${num(team.attitude)}</b><span>Actitud mitjana</span></div>
            <div class="stat"><b>${pct(team.goals)}</b><span>Objectius complerts</span></div>
          </div>
        </div>
        ${teamGoalsCard()}
        ${list.map(({ p, s }) => `
          <div class="card clickable" data-go="#/jugadora/${p.id}">
            <div class="row"><div class="avatar">${esc(p.number || initials(p.name))}</div><b class="grow">${esc(p.name)}</b>
              <span class="muted">${s.present}/${s.total} assist.</span></div>
            <div style="margin-top:10px">
              <div class="scale-label"><span>Valoració</span><b>${num(s.rating)}</b></div>
              <div class="bar"><i style="width:${(s.rating || 0) * 10}%"></i></div>
              <div class="scale-label" style="margin-top:6px"><span>Actitud</span><b>${num(s.attitude)}</b></div>
              <div class="bar"><i style="width:${(s.attitude || 0) * 10}%"></i></div>
              <div class="scale-label" style="margin-top:6px"><span>Objectius complerts</span><b>${pct(s.goals)}</b></div>
              <div class="bar ok"><i style="width:${(s.goals || 0) * 100}%"></i></div>
            </div>
          </div>`).join('')}`;
    },

    ajustes() {
      return `
        <h2>Ajustos</h2>
        ${installCard()}
        <div class="card">
          <label class="field" style="margin:0"><span>Nom de l'equip</span>
            <input type="text" id="team-input" maxlength="40" value="${esc(db.team)}"></label>
        </div>
        <div class="card">
          <h3>Còpia de seguretat</h3>
          <p class="muted">${cloud?.kind === 'firebase'
            ? `Les dades es desen al núvol amb el teu compte de Google (${esc(fbUser?.email || '')}), així que les veuràs igual des del mòbil o l'ordinador. Tot i així, pots desar-ne una còpia.`
            : cloud
            ? 'Les dades es desen al teu compte de Claude, així que les veuràs igual des del mòbil o l\'ordinador. Tot i així, pots desar-ne una còpia.'
            : 'Les dades només es desen en aquest navegador i en aquest dispositiu. Descarrega\'n una còpia de tant en tant, o fes-la servir per passar les dades a un altre mòbil o ordinador.'}</p>
          <div class="row wrap">
            <button class="btn" data-act="export">⬇️ Descarrega una còpia</button>
            <label class="btn">⬆️ Carrega una còpia<input type="file" id="import" accept="application/json,.json" hidden></label>
          </div>
        </div>
        ${cloud?.kind === 'firebase' ? `<div class="card"><h3>Sessió</h3>
          <p class="muted">Has iniciat la sessió com a ${esc(fbUser?.email || '')}.</p>
          <button class="btn" data-act="sign-out">Tanca la sessió</button></div>` : ''}
        <div class="card">
          <h3>Esborra-ho tot</h3>
          <p class="muted">Elimina totes les jugadores i entrenaments.</p>
          <button class="btn danger" data-act="wipe">Esborra totes les dades</button>
        </div>`;
    }
  };

  // ---------- Instal·lar l'app al mòbil ----------
  let installEvent = null;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installEvent = ev; if (route().name === 'ajustes') render(); });
  window.addEventListener('appinstalled', () => { installEvent = null; toast('App instal·lada'); });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
  function installCard() {
    if (standalone() || location.protocol === 'file:') return '';
    return `<div class="card"><h3>Instal·la l'app al mòbil</h3>
      ${installEvent ? `<p class="muted">Tindràs la icona a la pantalla d'inici i s'obrirà com una app.</p>
        <button class="btn primary" data-act="install">📲 Instal·la l'app</button>`
      : isIOS ? `<p class="muted">A l'iPhone, obre aquesta pàgina amb <b>Safari</b>, prem el botó <b>Comparteix</b> (el quadrat amb la fletxa) i tria <b>Afegeix a la pantalla d'inici</b>.</p>`
      : `<p class="muted">Obre el menú del navegador (⋮) i tria <b>Instal·la l'aplicació</b> o <b>Afegeix a la pantalla d'inici</b>.</p>`}
    </div>`;
  }

  // ---------- Router ----------
  function route() {
    const [, name = 'entrenos', id] = (location.hash || '#/entrenos').split('/');
    return { name: views[name] ? name : 'entrenos', id };
  }
  const tabOf = { entreno: 'entrenos', jugadora: 'jugadoras' };

  function render() {
    if (db.team === 'Mi equipo') db.team = 'El meu equip'; // nom per defecte de la versió en castellà
    const { name, id } = route();
    document.getElementById('team-name').textContent = db.team || 'El meu equip';
    document.title = `${db.team || 'El meu equip'} · Bàsquet`;
    $view.innerHTML = cloudBanner() + views[name](id);
    const tab = tabOf[name] || name;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  }

  let lastRoute = '';
  window.addEventListener('hashchange', () => {
    if (!$panel.hidden) closePanel();
    render();
    if (location.hash !== lastRoute) window.scrollTo(0, 0);
    lastRoute = location.hash;
  });

  // ---------- Eventos ----------
  document.querySelector('.tabs').addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]');
    if (b && !$panel.hidden) closePanel();
    if (b) location.hash = '#/' + b.dataset.tab;
  });

  $view.addEventListener('click', async ev => {
    const go = ev.target.closest('[data-go]');
    const el = ev.target.closest('[data-act]');
    if (el) {
      const a = el.dataset.act;
      const { id: rid } = route();
      if (a === 'new-training') {
        const t = { id: uid(), date: today(), note: '', entries: {} };
        db.trainings.push(t); save();
        location.hash = '#/entreno/' + t.id;
      } else if (a === 'del-training') {
        if (await confirmDlg('Vols esborrar aquest entrenament i totes les seves valoracions?')) {
          db.trainings = db.trainings.filter(t => t.id !== el.dataset.id); save();
          location.hash = '#/entrenos'; toast('Entrenament esborrat');
        }
      } else if (a === 'set') {
        const e = entry(training(rid), el.dataset.pid);
        const v = Number(el.dataset.v);
        e[el.dataset.field] = e[el.dataset.field] === v ? null : v; // pulsar otra vez = quitar
        save(); render();
      } else if (a === 'goal') {
        const e = entry(training(rid), el.dataset.pid);
        const v = el.dataset.v === '1';
        e.goals[el.dataset.gid] = e.goals[el.dataset.gid] === v ? null : v;
        save(); render();
      } else if (a === 'install') {
        if (installEvent) { installEvent.prompt(); installEvent.userChoice.finally(() => { installEvent = null; render(); }); }
      } else if (a === 'sign-in') {
        signIn();
      } else if (a === 'sign-out') {
        fbApi.signOut(fbAuth);
      } else if (a === 'share' || a === 'new-token') {
        const p = player(el.dataset.id);
        if (a === 'new-token') {
          if (!await confirmDlg(`L'enllaç antic de ${p.name} deixarà de funcionar i les seves autovaloracions anteriors ja no es veuran. Vols crear-ne un de nou?`, 'Canvia l\'enllaç')) return;
          deleteSelfRatings(p.token);
          p.token = newToken(); save(); render(); toast('Enllaç nou creat');
          return;
        }
        if (!p.token) { p.token = newToken(); save(); render(); }
        const url = shareUrl(p);
        if (navigator.share) {
          try { await navigator.share({ title: `${db.team} · ${p.name}`, text: `Hola ${p.name}! Aquí pots veure com vas i valorar els entrenaments:`, url }); } catch (e) { /* cancel·lat */ }
        } else {
          try { await navigator.clipboard.writeText(url); toast('Enllaç copiat'); }
          catch (e) { openPanel(`<p>Copia aquest enllaç i envia'l a ${esc(p.name)}:</p><input type="text" readonly value="${esc(url)}" style="width:100%"><div class="row" style="justify-content:flex-end;margin-top:10px"><button type="button" class="btn primary" data-r>D'acord</button></div>`, ev => { if (ev.target.closest('[data-r]')) closePanel(); }); }
        }
      } else if (a === 'new-player') {
        playerForm(null);
      } else if (a === 'edit-player') {
        playerForm(player(el.dataset.id));
      } else if (a === 'del-player') {
        const p = player(el.dataset.id);
        const linkTxt = p.token ? ' El seu enllaç deixarà de funcionar i s\'esborraran les seves autovaloracions.' : '';
        if (await confirmDlg(`Vols esborrar ${p.name}? També s'esborraran les seves valoracions de tots els entrenaments.${linkTxt} No es pot desfer.`)) {
          if (p.token) deleteSelfRatings(p.token);
          db.players = db.players.filter(x => x.id !== p.id);
          db.trainings.forEach(t => delete t.entries[p.id]);
          save(); location.hash = '#/jugadoras'; toast('Jugadora esborrada');
        }
      } else if (a === 'archive-goal' || a === 'unarchive-goal') {
        const g = player(rid).goals.find(x => x.id === el.dataset.gid);
        if (a === 'archive-goal' && !await confirmDlg(`Vols marcar «${g.text}» com a aconseguit? Passarà a objectius anteriors.`, 'Sí, aconseguit')) return;
        g.archived = a === 'archive-goal'; save(); render();
        toast(g.archived ? 'Objectiu mogut a anteriors' : 'Objectiu reactivat');
      } else if (a === 'archive-tgoal' || a === 'unarchive-tgoal') {
        const g = db.teamGoals.find(x => x.id === el.dataset.gid);
        if (a === 'archive-tgoal' && !await confirmDlg(`Vols marcar «${g.text}» com a aconseguit per l'equip?`, 'Sí, aconseguit')) return;
        g.archived = a === 'archive-tgoal'; save(); render();
        toast(g.archived ? 'Objectiu d\'equip aconseguit' : 'Objectiu reactivat');
      } else if (a === 'del-tgoal') {
        const g = db.teamGoals.find(x => x.id === el.dataset.gid);
        if (!await confirmDlg(`Vols esborrar l'objectiu d'equip «${g.text}»?`)) return;
        db.teamGoals = db.teamGoals.filter(x => x.id !== g.id); save(); render();
      } else if (a === 'del-goal') {
        const p = player(rid);
        p.goals = p.goals.filter(x => x.id !== el.dataset.gid); save(); render();
      } else if (a === 'export') {
        const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `equip-basquet-${today()}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        if (window.claude) {
          try { await navigator.clipboard.writeText(JSON.stringify(db)); toast('Còpia copiada al porta-retalls'); } catch (e) { /* nada */ }
        }
      } else if (a === 'wipe') {
        if (await confirmDlg('N\'estàs segura? S\'esborraran totes les jugadores i entrenaments. No es pot desfer.', 'Esborra-ho tot')) {
          db.players.forEach(p => deleteSelfRatings(p.token));
          db = blank(); save(); render(); toast('Dades esborrades');
        }
      }
      return;
    }
    if (go && !ev.target.closest('a, input, label')) location.hash = go.dataset.go;
  });

  $view.addEventListener('change', async ev => {
    const el = ev.target;
    const { name, id } = route();
    if (el.dataset.tfield) {
      const t = training(id);
      t[el.dataset.tfield] = el.dataset.tfield === 'date' ? (el.value || t.date) : el.value;
      save(); toast('Desat');
    } else if (el.dataset.act === 'present') {
      entry(training(id), el.dataset.pid).present = el.checked;
      save(); render();
    } else if (el.id === 'team-input') {
      db.team = el.value.trim() || 'El meu equip'; save(); render(); toast('Desat');
    } else if (el.id === 'import' && el.files[0]) {
      try {
        const data = JSON.parse(await el.files[0].text());
        if (!Array.isArray(data.players) || !Array.isArray(data.trainings)) throw new Error('formato');
        if (await confirmDlg('Això substituirà les dades actuals per les de la còpia. Vols continuar?', 'Carrega')) {
          db = Object.assign(blank(), data); save(); render(); toast('Còpia carregada');
        }
      } catch (e) {
        toast('El fitxer no és una còpia vàlida');
      }
      el.value = '';
    }
  });

  $view.addEventListener('submit', ev => {
    const fid = ev.target.id;
    if (fid !== 'goal-form' && fid !== 'tgoal-form') return;
    ev.preventDefault();
    const text = ev.target.elements.g.value.trim();
    if (!text) return;
    const goal = { id: uid(), text, archived: false };
    if (fid === 'tgoal-form') db.teamGoals.push(goal); else player(route().id).goals.push(goal);
    save(); render();
    document.querySelector(`#${fid} input`)?.focus();
  });

  render();
  connectCloud();
})();
