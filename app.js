/* Mi equipo · Baloncesto — app de una sola página, datos guardados en el navegador (localStorage) */
(() => {
  'use strict';

  const KEY = 'baloncesto-equipo-v1';
  const $view = document.getElementById('view');

  // ---------- Datos ----------
  const blank = () => ({ version: 1, team: 'Mi equipo', players: [], trainings: [] });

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
    const out = { 'meta/equipo': { team: db.team, version: db.version } };
    for (const p of db.players) out['players/' + p.id] = p;
    for (const t of db.trainings) out['trainings/' + t.id] = t;
    return out;
  }
  function write(path, data) {
    queue[path] = (queue[path] || Promise.resolve())
      .then(() => data == null ? cloud.doc(path).delete() : cloud.doc(path).set(data))
      .catch(e => { console.error(e); delete synced[path]; toast('No se pudo guardar en la nube'); });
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
    return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  };
  const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const num = v => v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('es-ES');
  const pct = v => v == null ? '–' : Math.round(v * 100) + '%';

  const player = id => db.players.find(p => p.id === id);
  const training = id => db.trainings.find(t => t.id === id);
  const activeGoals = p => p.goals.filter(g => !g.archived);
  const sortedPlayers = () => [...db.players].sort((a, b) =>
    (Number(a.number) || 999) - (Number(b.number) || 999) || a.name.localeCompare(b.name, 'es'));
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

  function confirmDlg(text, okLabel = 'Borrar') {
    return new Promise(resolve => {
      openPanel(`
        <p>${esc(text)}</p>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-r="0">Cancelar</button>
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
        <h2>${isNew ? 'Nueva jugadora' : 'Editar jugadora'}</h2>
        <label class="field"><span>Nombre</span>
          <input type="text" name="name" required maxlength="60" value="${esc(p?.name)}" autocomplete="off" enterkeyhint="next"></label>
        <label class="field"><span>Dorsal (opcional)</span>
          <input type="number" name="number" min="0" max="99" inputmode="numeric" value="${esc(p?.number)}"></label>
        ${isNew ? `<label class="field"><span>Objetivos individuales (uno por línea, opcional)</span>
          <textarea name="goals" placeholder="Ej.: Mejorar el tiro libre&#10;Comunicar más en defensa"></textarea></label>` : ''}
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn" data-cancel>Cancelar</button>
          <button type="submit" class="btn primary">${isNew ? 'Añadir' : 'Guardar'}</button>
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
        toast('Jugadora añadida');
      } else {
        p.name = name; p.number = number;
        toast('Guardado');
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

  // ---------- Vistas ----------
  const views = {
    entrenos() {
      const list = sortedTrainings();
      return `
        <div class="row spread"><h2>Entrenamientos</h2>
          <button class="btn primary" data-act="new-training">+ Nuevo entreno</button></div>
        ${db.players.length === 0 ? `<div class="card muted">Primero añade a tus jugadoras en la pestaña <b>Jugadoras</b>.</div>` : ''}
        ${list.length === 0 ? `<div class="empty">Aún no hay entrenamientos.</div>` :
          list.map(t => {
            const present = db.players.filter(p => t.entries[p.id]?.present !== false).length;
            const rated = db.players.filter(p => t.entries[p.id]?.present !== false && t.entries[p.id]?.rating != null).length;
            return `<div class="card clickable" data-go="#/entreno/${t.id}">
              <div class="row spread"><b>${esc(fmtDate(t.date))}</b>
                <span class="pill ${rated && rated === present ? 'ok' : ''}">${rated}/${present} valoradas</span></div>
              ${t.note ? `<div class="muted" style="margin-top:4px">${esc(t.note)}</div>` : ''}
            </div>`;
          }).join('')}`;
    },

    entreno(id) {
      const t = training(id);
      if (!t) return `<div class="empty">Ese entreno no existe.</div>`;
      const players = sortedPlayers();
      return `
        <div class="row spread"><button class="btn small" data-go="#/entrenos">← Entrenos</button>
          <button class="btn small danger" data-act="del-training" data-id="${t.id}">Borrar entreno</button></div>
        <div class="card" style="margin-top:12px">
          <label class="field"><span>Fecha</span>
            <input type="date" data-tfield="date" value="${esc(t.date)}"></label>
          <label class="field" style="margin:0"><span>Notas del entreno (opcional)</span>
            <textarea data-tfield="note" placeholder="Qué se trabajó, incidencias…">${esc(t.note)}</textarea></label>
        </div>
        ${players.length === 0 ? `<div class="empty">No hay jugadoras. Añádelas en la pestaña Jugadoras.</div>` : ''}
        ${players.map(p => {
          const e = entry(t, p.id);
          const goals = p.goals.filter(g => !g.archived || e.goals[g.id] != null);
          return `<div class="card ${e.present ? '' : 'absent'}" id="p-${p.id}">
            <div class="row spread">
              <div class="row grow"><div class="avatar">${esc(p.number || initials(p.name))}</div><b class="grow">${esc(p.name)}</b></div>
              <label class="switch"><input type="checkbox" data-act="present" data-pid="${p.id}" ${e.present ? 'checked' : ''}> Asiste</label>
            </div>
            ${e.present ? `
              <div style="margin-top:12px">
                <div class="scale-label"><span>Valoración del entreno</span><b>${e.rating ?? '–'}/10</b></div>
                ${scale('rating', e.rating, p.id)}
                <div class="scale-label"><span>Actitud</span><b>${e.attitude ?? '–'}/10</b></div>
                ${scale('attitude', e.attitude, p.id)}
                <h3 style="margin-top:6px">Objetivos</h3>
                ${goals.length === 0 ? `<div class="muted">Sin objetivos. Puedes añadirlos en su ficha.</div>` :
                  goals.map(g => {
                    const v = e.goals[g.id];
                    return `<div class="goal"><span class="txt">${esc(g.text)}</span>
                      <span class="tri">
                        <button type="button" class="yes ${v === true ? 'on' : ''}" data-act="goal" data-pid="${p.id}" data-gid="${g.id}" data-v="1" aria-label="Cumplido">✓</button>
                        <button type="button" class="no ${v === false ? 'on' : ''}" data-act="goal" data-pid="${p.id}" data-gid="${g.id}" data-v="0" aria-label="No cumplido">✗</button>
                      </span></div>`;
                  }).join('')}
              </div>` : `<div class="muted" style="margin-top:6px">No ha venido a este entreno.</div>`}
          </div>`;
        }).join('')}`;
    },

    jugadoras() {
      const list = sortedPlayers();
      return `
        <div class="row spread"><h2>Jugadoras</h2>
          <button class="btn primary" data-act="new-player">+ Añadir</button></div>
        ${list.length === 0 ? `<div class="empty">Todavía no hay jugadoras.<br>Pulsa <b>+ Añadir</b> para empezar.</div>` :
          list.map(p => {
            const s = statsFor(p);
            return `<div class="card clickable row" data-go="#/jugadora/${p.id}">
              <div class="avatar">${esc(p.number || initials(p.name))}</div>
              <div class="grow"><b>${esc(p.name)}</b>
                <div class="muted">${activeGoals(p).length} objetivos · media ${num(s.rating)} · actitud ${num(s.attitude)}</div></div>
              <span class="muted">›</span>
            </div>`;
          }).join('')}`;
    },

    jugadora(id) {
      const p = player(id);
      if (!p) return `<div class="empty">Esa jugadora no existe.</div>`;
      const s = statsFor(p);
      const active = activeGoals(p), archived = p.goals.filter(g => g.archived);
      const goalRow = g => {
        const gs = goalStats(p, g.id);
        return `<div class="goal"><div class="txt">${esc(g.text)}
            <div class="muted">${gs.checked ? `${gs.met}/${gs.checked} cumplido` : 'Sin registros'}</div></div>
          <button class="btn small" data-act="${g.archived ? 'unarchive' : 'archive'}-goal" data-gid="${g.id}">${g.archived ? 'Reactivar' : 'Conseguido / quitar'}</button>
          ${gs.checked === 0 ? `<button class="btn small danger" data-act="del-goal" data-gid="${g.id}" aria-label="Borrar objetivo">🗑</button>` : ''}
        </div>`;
      };
      return `
        <div class="row spread"><button class="btn small" data-go="#/jugadoras">← Jugadoras</button>
          <div class="row"><button class="btn small" data-act="edit-player" data-id="${p.id}">Editar</button>
          <button class="btn small danger" data-act="del-player" data-id="${p.id}">Borrar</button></div></div>
        <div class="card" style="margin-top:12px">
          <div class="row"><div class="avatar">${esc(p.number || initials(p.name))}</div>
            <div><h2 style="margin:0">${esc(p.name)}</h2>${p.number ? `<div class="muted">Dorsal ${esc(p.number)}</div>` : ''}</div></div>
          <div class="stats">
            <div class="stat"><b>${num(s.rating)}</b><span>Valoración media</span></div>
            <div class="stat"><b>${num(s.attitude)}</b><span>Actitud media</span></div>
            <div class="stat"><b>${pct(s.goals)}</b><span>Objetivos cumplidos</span></div>
          </div>
          <div class="muted" style="margin-top:8px">Asistencia: ${s.present}/${s.total} entrenos</div>
        </div>
        <div class="card">
          <h3>Objetivos individuales</h3>
          ${active.length ? active.map(goalRow).join('') : `<div class="muted">Sin objetivos activos.</div>`}
          <form class="row" id="goal-form" style="margin-top:10px">
            <input type="text" name="g" placeholder="Nuevo objetivo…" maxlength="120" autocomplete="off">
            <button class="btn primary">Añadir</button>
          </form>
          ${archived.length ? `<details style="margin-top:10px"><summary class="muted">Objetivos anteriores (${archived.length})</summary>
            ${archived.map(goalRow).join('')}</details>` : ''}
        </div>
        <div class="card">
          <h3>Historial</h3>
          ${s.hist.length === 0 ? `<div class="muted">Aún no hay entrenos.</div>` : `
          <table class="history"><thead><tr><th>Fecha</th><th>Valor.</th><th>Actitud</th><th>Objetivos</th></tr></thead><tbody>
            ${s.hist.map(({ t, e }) => {
              if (e.present === false) return `<tr><td><a href="#/entreno/${t.id}">${esc(fmtDate(t.date))}</a></td><td colspan="3" class="muted">No vino</td></tr>`;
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
      if (!list.length) return `<h2>Resumen</h2><div class="empty">Añade jugadoras y entrenos para ver el resumen.</div>`;
      const team = {
        rating: avg(list.map(x => x.s.rating).filter(v => v != null)),
        attitude: avg(list.map(x => x.s.attitude).filter(v => v != null)),
        goals: (() => { const m = list.reduce((a, x) => a + x.s.met, 0), c = list.reduce((a, x) => a + x.s.checked, 0); return c ? m / c : null; })()
      };
      return `
        <h2>Resumen del equipo</h2>
        <div class="card">
          <div class="muted">${db.trainings.length} entrenos registrados</div>
          <div class="stats">
            <div class="stat"><b>${num(team.rating)}</b><span>Valoración media</span></div>
            <div class="stat"><b>${num(team.attitude)}</b><span>Actitud media</span></div>
            <div class="stat"><b>${pct(team.goals)}</b><span>Objetivos cumplidos</span></div>
          </div>
        </div>
        ${list.map(({ p, s }) => `
          <div class="card clickable" data-go="#/jugadora/${p.id}">
            <div class="row"><div class="avatar">${esc(p.number || initials(p.name))}</div><b class="grow">${esc(p.name)}</b>
              <span class="muted">${s.present}/${s.total} asist.</span></div>
            <div style="margin-top:10px">
              <div class="scale-label"><span>Valoración</span><b>${num(s.rating)}</b></div>
              <div class="bar"><i style="width:${(s.rating || 0) * 10}%"></i></div>
              <div class="scale-label" style="margin-top:6px"><span>Actitud</span><b>${num(s.attitude)}</b></div>
              <div class="bar"><i style="width:${(s.attitude || 0) * 10}%"></i></div>
              <div class="scale-label" style="margin-top:6px"><span>Objetivos cumplidos</span><b>${pct(s.goals)}</b></div>
              <div class="bar ok"><i style="width:${(s.goals || 0) * 100}%"></i></div>
            </div>
          </div>`).join('')}`;
    },

    ajustes() {
      return `
        <h2>Ajustes</h2>
        <div class="card">
          <label class="field" style="margin:0"><span>Nombre del equipo</span>
            <input type="text" id="team-input" maxlength="40" value="${esc(db.team)}"></label>
        </div>
        <div class="card">
          <h3>Copia de seguridad</h3>
          <p class="muted">${cloud
            ? 'Los datos se guardan en tu cuenta de Claude, así que los verás igual desde el móvil o el ordenador. Aun así puedes guardar una copia.'
            : 'Los datos se guardan solo en este navegador y en este dispositivo. Descarga una copia de vez en cuando, o úsala para pasar los datos a otro móvil u ordenador.'}</p>
          <div class="row wrap">
            <button class="btn" data-act="export">⬇️ Descargar copia</button>
            <label class="btn">⬆️ Cargar copia<input type="file" id="import" accept="application/json,.json" hidden></label>
          </div>
        </div>
        <div class="card">
          <h3>Borrar todo</h3>
          <p class="muted">Elimina todas las jugadoras y entrenos.</p>
          <button class="btn danger" data-act="wipe">Borrar todos los datos</button>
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
    const { name, id } = route();
    document.getElementById('team-name').textContent = db.team || 'Mi equipo';
    document.title = `${db.team || 'Mi equipo'} · Baloncesto`;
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
        if (await confirmDlg('¿Borrar este entreno y todas sus valoraciones?')) {
          db.trainings = db.trainings.filter(t => t.id !== el.dataset.id); save();
          location.hash = '#/entrenos'; toast('Entreno borrado');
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
        if (await confirmDlg(`¿Borrar a ${p.name}? También se borrarán sus valoraciones de todos los entrenos.`)) {
          db.players = db.players.filter(x => x.id !== p.id);
          db.trainings.forEach(t => delete t.entries[p.id]);
          save(); location.hash = '#/jugadoras'; toast('Jugadora borrada');
        }
      } else if (a === 'archive-goal' || a === 'unarchive-goal') {
        const g = player(rid).goals.find(x => x.id === el.dataset.gid);
        g.archived = a === 'archive-goal'; save(); render();
        toast(g.archived ? 'Objetivo movido a anteriores' : 'Objetivo reactivado');
      } else if (a === 'del-goal') {
        const p = player(rid);
        p.goals = p.goals.filter(x => x.id !== el.dataset.gid); save(); render();
      } else if (a === 'export') {
        const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `equipo-baloncesto-${today()}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        if (window.claude) {
          try { await navigator.clipboard.writeText(JSON.stringify(db)); toast('Copia copiada al portapapeles'); } catch (e) { /* nada */ }
        }
      } else if (a === 'wipe') {
        if (await confirmDlg('¿Seguro? Se borrarán todas las jugadoras y entrenos. Esto no se puede deshacer.', 'Borrar todo')) {
          db = blank(); save(); render(); toast('Datos borrados');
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
      save(); toast('Guardado');
    } else if (el.dataset.act === 'present') {
      entry(training(id), el.dataset.pid).present = el.checked;
      save(); render();
    } else if (el.id === 'team-input') {
      db.team = el.value.trim() || 'Mi equipo'; save(); render(); toast('Guardado');
    } else if (el.id === 'import' && el.files[0]) {
      try {
        const data = JSON.parse(await el.files[0].text());
        if (!Array.isArray(data.players) || !Array.isArray(data.trainings)) throw new Error('formato');
        if (await confirmDlg('Esto sustituirá los datos actuales por los de la copia. ¿Continuar?', 'Cargar')) {
          db = Object.assign(blank(), data); save(); render(); toast('Copia cargada');
        }
      } catch (e) {
        toast('El archivo no es una copia válida');
      }
      el.value = '';
    }
  });

  $view.addEventListener('submit', ev => {
    if (ev.target.id !== 'goal-form') return;
    ev.preventDefault();
    const input = ev.target.elements.g;
    const text = input.value.trim();
    if (!text) return;
    player(route().id).goals.push({ id: uid(), text, archived: false });
    save(); render();
    document.querySelector('#goal-form input')?.focus();
  });

  render();
  connectCloud();
})();
