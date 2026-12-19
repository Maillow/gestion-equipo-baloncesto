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

  // Guardado: siempre en este navegador; además en la nube cuando la app se abre como página de Claude.
  let cloud = null;              // espacio de datos en la nube, o null
  let synced = {};               // 'colección/id' -> JSON guardado en la nube
  const queue = {};              // una escritura a la vez por documento

  function cloudDocs() {
    const out = { 'meta/equipo': { team: db.team, teamGoals: db.teamGoals, version: db.version } };
    for (const p of db.players) out['players/' + p.id] = p;
    for (const t of db.trainings) out['trainings/' + t.id] = t;
    return out;
  }
  function write(path, data) {
    queue[path] = (queue[path] || Promise.resolve())
      .then(() => data == null ? cloud.doc(path).delete() : cloud.doc(path).set(data))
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
  }

  async function connectCloud() {
    if (!window.claude?.use) return;
    let handle;
    try { handle = await window.claude.use('db'); } catch (e) { return; }
    if (!handle) return;
    try {
      const [ps, ts, meta] = await Promise.all([
        handle.collection('players').get(), handle.collection('trainings').get(), handle.doc('meta/equipo').get()
      ]);
      if (ps.metadata?.fromCache || ts.metadata?.fromCache) return; // sin respuesta fiable: seguimos en local
      cloud = handle;
      const empty = !meta.exists && ps.docs.length === 0 && ts.docs.length === 0;
      if (empty) { save(); }   // primera vez: sube lo que hubiera en este navegador
      else {
        db = Object.assign(blank(), {
          team: meta.exists ? meta.data().team : db.team,
          teamGoals: meta.exists ? structuredClone(meta.data().teamGoals || []) : db.teamGoals,
          players: ps.docs.map(d => structuredClone(d.data())),
          trainings: ts.docs.map(d => structuredClone(d.data()))
        });
        synced = {};
        for (const [path, data] of Object.entries(cloudDocs())) synced[path] = JSON.stringify(data);
        try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* nada */ }
        render();
      }
      document.body.classList.add('cloud');
    } catch (e) {
      console.error(e);
    }
  }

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
                <div class="scale-label"><span>Valoració de l'entrenament</span><b>${e.rating ?? '–'}/10</b></div>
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
          <table class="history"><thead><tr><th>Data</th><th>Valor.</th><th>Actitud</th><th>Objectius</th></tr></thead><tbody>
            ${s.hist.map(({ t, e }) => {
              if (e.present === false) return `<tr><td><a href="#/entreno/${t.id}">${esc(fmtDate(t.date))}</a></td><td colspan="3" class="muted">No va venir</td></tr>`;
              const vals = Object.values(e.goals || {}).filter(v => v != null);
              return `<tr><td><a href="#/entreno/${t.id}">${esc(fmtDate(t.date))}</a></td>
                <td>${e.rating ?? '–'}</td><td>${e.attitude ?? '–'}</td>
                <td>${vals.length ? `${vals.filter(Boolean).length}/${vals.length}` : '–'}</td></tr>`;
            }).join('')}
          </tbody></table>`}
        </div>`;
    },

    resumen() {
      const list = sortedPlayers().map(p => ({ p, s: statsFor(p) }));
      if (!list.length) return `<h2>Resum</h2>${teamGoalsCard()}<div class="empty">Afegeix jugadores i entrenaments per veure el resum.</div>`;
      const team = {
        rating: avg(list.map(x => x.s.rating).filter(v => v != null)),
        attitude: avg(list.map(x => x.s.attitude).filter(v => v != null)),
        goals: (() => { const m = list.reduce((a, x) => a + x.s.met, 0), c = list.reduce((a, x) => a + x.s.checked, 0); return c ? m / c : null; })()
      };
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
        <div class="card">
          <label class="field" style="margin:0"><span>Nom de l'equip</span>
            <input type="text" id="team-input" maxlength="40" value="${esc(db.team)}"></label>
        </div>
        <div class="card">
          <h3>Còpia de seguretat</h3>
          <p class="muted">${cloud
            ? 'Les dades es desen al teu compte de Claude, així que les veuràs igual des del mòbil o l\'ordinador. Tot i així, pots desar-ne una còpia.'
            : 'Les dades només es desen en aquest navegador i en aquest dispositiu. Descarrega\'n una còpia de tant en tant, o fes-la servir per passar les dades a un altre mòbil o ordinador.'}</p>
          <div class="row wrap">
            <button class="btn" data-act="export">⬇️ Descarrega una còpia</button>
            <label class="btn">⬆️ Carrega una còpia<input type="file" id="import" accept="application/json,.json" hidden></label>
          </div>
        </div>
        <div class="card">
          <h3>Esborra-ho tot</h3>
          <p class="muted">Elimina totes les jugadores i entrenaments.</p>
          <button class="btn danger" data-act="wipe">Esborra totes les dades</button>
        </div>`;
    }
  };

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
    $view.innerHTML = views[name](id);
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
      } else if (a === 'new-player') {
        playerForm(null);
      } else if (a === 'edit-player') {
        playerForm(player(el.dataset.id));
      } else if (a === 'del-player') {
        const p = player(el.dataset.id);
        if (await confirmDlg(`Vols esborrar ${p.name}? També s'esborraran les seves valoracions de tots els entrenaments.`)) {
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
