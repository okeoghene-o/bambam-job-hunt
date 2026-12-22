/* Bambam's Big Job Hunt — app logic.
   Data lives in Supabase: one row per signed-in user in public.tracker, holding the whole tracker as JSON. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.TRACKER_CONFIG || {};

  var STATUSES = ['Interested', 'Applied', 'Screening / assessment', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Closed'];
  var ACTIVE = ['Applied', 'Screening / assessment', 'Interview'];
  var CLOSED = ['Rejected', 'Withdrawn', 'Closed'];
  var TRACKS = ['Business / Systems Analyst', 'Land & regulatory', 'Adjudication & tribunal', 'Policy / program / project'];
  var THEMES = ['Land files', 'Stakeholder & Indigenous consultation', 'Requirements gathering', 'Process improvement', 'Difficult decisions', 'Writing reasoned decisions', 'Procedural fairness', 'Other'];
  var APP_FIELDS = ['role', 'employer', 'location', 'track', 'status', 'link', 'salary', 's100', 'closing', 'applied', 'next', 'nextDate', 'contact', 'followed', 'notes'];

  var sb = null, user = null;
  var state = blank();
  var loadFailed = false;
  var leads = [];            // new job leads from public.leads
  var leadsStatus = 'idle';  // idle | ok | missing | error

  /* ---------- helpers ---------- */
  function blank() { return { apps: [], weeks: {}, mode: 'free', view: 'board', wins: [], stories: [], outreach: [] }; }
  function normalize(d) {
    d = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
    var out = blank();
    ['apps', 'wins', 'stories', 'outreach'].forEach(function (k) { if (Array.isArray(d[k])) out[k] = d[k].filter(function (x) { return x && typeof x === 'object'; }); });
    if (d.weeks && typeof d.weeks === 'object' && !Array.isArray(d.weeks)) out.weeks = d.weeks;
    out.mode = d.mode === 'emp' ? 'emp' : 'free';
    if (typeof d.photo === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(d.photo) && d.photo.length < 400000) out.photo = d.photo;
    if (d.mode2 === 'light' || d.mode2 === 'dark') out.mode2 = d.mode2;
    if (typeof d.mascot === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(d.mascot) && d.mascot.length < 400000) out.mascot = d.mascot;
    out.view = d.view === 'table' ? 'table' : 'board';
    out.planStart = '2026-12-21';
    if (d.planStart !== out.planStart && Object.keys(out.weeks).length) { out.oldWeeks = out.weeks; out.weeks = {}; }
    else if (d.oldWeeks) out.oldWeeks = d.oldWeeks;
    out.apps.forEach(function (a) {
      if (!a.id) a.id = uid('r');
      if (STATUSES.indexOf(a.status) < 0) a.status = 'Interested';
      if (TRACKS.indexOf(a.track) < 0) a.track = TRACKS[0];
      if (['Yes', 'No', 'Unknown'].indexOf(a.s100) < 0) a.s100 = 'Unknown';
    });
    out.wins.forEach(function (w) { if (!w.id) w.id = uid('w'); });
    out.stories.forEach(function (s) { if (!s.id) s.id = uid('s'); if (THEMES.indexOf(s.theme) < 0) s.theme = 'Other'; });
    return out;
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function diff(a, b) { return Math.round((b - a) / 86400000); }
  var NOW = new Date();
  var TODAY = parse(iso(NOW));
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmt(s) { var d = typeof s === 'string' ? parse(s) : s; return d ? d.getDate() + ' ' + MON[d.getMonth()] : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : ''; }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function findApp(id) { return state.apps.find(function (x) { return x.id === id; }); }

  /* ---------- screens ---------- */
  var SCREENS = ['loading', 'setup', 'auth', 'reset', 'app'];
  function show(name) { SCREENS.forEach(function (s) { $('screen-' + s).hidden = s !== name; }); }

  /* ---------- saving ---------- */
  var saveEl = $('saveState');
  var saveTimer = null, saving = false, again = false, retryTimer = null;
  var localEdits = 0;
  function save() {
    localEdits++;
    if (!user || loadFailed) return;
    clearTimeout(saveTimer);
    saveEl.textContent = 'Saving…';
    saveTimer = setTimeout(persist, 500);
  }
  async function persist() {
    saveTimer = null;
    if (saving) { again = true; return; }
    saving = true;
    clearTimeout(retryTimer);
    var res;
    try {
      res = await sb.from('tracker').upsert({ user_id: user.id, data: state, updated_at: new Date().toISOString() });
    } catch (e) { res = { error: e }; }
    saving = false;
    if (res.error) {
      saveEl.textContent = navigator.onLine === false ? 'Offline – will save when you reconnect' : 'Not saved yet – retrying';
      retryTimer = setTimeout(persist, 6000);
      return;
    }
    if (again) { again = false; persist(); return; }
    saveEl.textContent = 'Saved';
  }
  window.addEventListener('online', function () { if (user && !saving) persist(); });
  window.addEventListener('beforeunload', function (e) { if (saveTimer || saving) { e.preventDefault(); e.returnValue = ''; } });

  /* Pick up changes made on another device when she comes back to this tab. */
  document.addEventListener('visibilitychange', async function () {
    if (document.visibilityState !== 'visible' || !user || saving || saveTimer || loadFailed) return;
    loadLeads();
    if ($('dlg').open) return;
    var before = localEdits;
    var r = await sb.from('tracker').select('data').eq('user_id', user.id).maybeSingle();
    if (r.error || !r.data) return;
    // Something changed here while we were asking (e.g. a photo picked from the file chooser): keep it.
    if (localEdits !== before || saving || saveTimer || $('dlg').open) return;
    var fresh = normalize(r.data.data);
    if (JSON.stringify(fresh) !== JSON.stringify(state)) { state = fresh; renderAll(); saveEl.textContent = 'Updated from another device'; }
  });

  function commit(celebrate) {
    renderAll();
    if (celebrate) confetti();
    save();
  }

  /* ---------- confetti ---------- */
  function confetti() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { saveEl.textContent = 'Congratulations!'; return; }
    var c = document.createElement('canvas'); c.id = 'confetti'; document.body.appendChild(c);
    var x = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight;
    var cs = getComputedStyle(document.documentElement);
    var cols = [cs.getPropertyValue('--accent'), cs.getPropertyValue('--lilac'), cs.getPropertyValue('--gold'), '#ffb3d1', '#d8c4f5'].map(function (s) { return s.trim() || '#e05a96'; });
    var P = [];
    for (var i = 0; i < 160; i++) P.push({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, c: cols[i % cols.length], a: Math.random() * 6, va: (Math.random() - .5) * .3 });
    var t0 = performance.now();
    (function f(t) {
      var k = (t - t0) / 1700; x.clearRect(0, 0, W, H);
      P.forEach(function (p) { p.x += p.vx; p.y += p.vy; p.vy += .45; p.vx *= .99; p.a += p.va; x.save(); x.globalAlpha = Math.max(0, 1 - k); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); });
      if (k < 1) requestAnimationFrame(f); else c.remove();
    })(t0);
  }

  /* ---------- weeks ---------- */
  var PLAN_START = '2026-12-21';
  var PH = [
    { w: [1, 2], name: 'Fresh start', focus: 'Holiday weeks: build the shortlist across all four tracks, polish stories, keep public-sector applications going', apps: '4', out: '8' },
    { w: [3, 6], name: 'Full pace', focus: 'January hiring restart: 6–8 tailored applications a week, first screenings, chase every follow-up', apps: '6–8', out: '15' },
    { w: [7, 9], name: 'Interviews', focus: 'Keep applying, prepare and practise; go/no-go on Mon 15 Feb', apps: '5', out: '10' },
    { w: [10, 13], name: 'Offers', focus: 'Final interviews, references, negotiation; start by 1 April', apps: '5', out: '10' }
  ];
  var W1 = parse(PLAN_START);
  function phaseOf(n) { for (var i = 0; i < PH.length; i++) if (n >= PH[i].w[0] && n <= PH[i].w[1]) return PH[i]; return PH[PH.length - 1]; }
  function weekRange(n) { var s = addDays(W1, (n - 1) * 7); return [s, addDays(s, 6)]; }
  function appsIn(s, e) { return state.apps.filter(function (a) { var d = parse(a.applied); return d && d >= s && d <= e; }).length; }
  function loggedIn(s, e) { return state.outreach.filter(function (o) { var d = parse(o.date); return d && d >= s && d <= e; }).length; }
  function outreachFor(n) { var r = weekRange(n), typed = (state.weeks['W' + n] || {}).out || 0; return Math.max(typed, loggedIn(r[0], r[1])); }
  function currentWeek() { return Math.floor(diff(W1, TODAY) / 7) + 1; }
  function streak() {
    var cur = currentWeek(), st = 0;
    for (var n = Math.min(cur - 1, 13); n >= 1; n--) { var r = weekRange(n); if (appsIn(r[0], r[1]) >= parseInt(phaseOf(n).apps, 10)) st++; else break; }
    return st;
  }

  /* ---------- flags ---------- */
  function flags(a) {
    var out = [];
    if (a.status === 'Applied' && parse(a.applied) && !a.followed) {
      var since = diff(parse(a.applied), TODAY);
      if (since >= 5) out.push(['warn', 'Follow up due (' + since + ' days)']);
      else out.push(['flat', 'Follow up ' + fmt(addDays(parse(a.applied), 5))]);
    }
    if (a.status === 'Interested' && parse(a.closing)) {
      var left = diff(TODAY, parse(a.closing));
      if (left < 0) out.push(['bad', 'Closed']);
      else if (left <= 3) out.push(['bad', 'Closes in ' + left + ' d']);
    }
    if (parse(a.nextDate) && ACTIVE.indexOf(a.status) > -1) {
      var nd = diff(TODAY, parse(a.nextDate));
      if (nd >= 0 && nd <= 3) out.push(['warn', (a.next || 'Next step') + ' ' + fmt(a.nextDate)]);
    }
    return out;
  }
  function statusClass(s) { return s === 'Offer' ? 'good' : CLOSED.indexOf(s) > -1 ? 'flat' : s === 'Interview' ? 'warn' : s === 'Screening / assessment' ? 'lilac' : ''; }
  function followDue() { return state.apps.filter(function (a) { return flags(a).some(function (f) { return f[1].indexOf('Follow up due') === 0; }); }).length; }
  function s100pill(v) { return v === 'Yes' ? '<span class="pill good">100k+</span>' : v === 'No' ? '<span class="pill bad">Under 100k</span>' : '<span class="pill flat">Unverified</span>'; }
  function postingLink(a, cls) { var u = safeUrl(a.link); return u ? '<a class="' + (cls || '') + '" href="' + esc(u) + '" target="_blank" rel="noopener">Posting ↗</a>' : ''; }

  /* ---------- hero ---------- */
  function ring(el, val, target, label, color) {
    var C = 2 * Math.PI * 30, p = Math.min(1, target ? val / target : 0);
    el.innerHTML = '<svg viewBox="0 0 76 76" aria-hidden="true"><circle class="bgc" cx="38" cy="38" r="30"/><circle class="fg" cx="38" cy="38" r="30" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - p)).toFixed(1) + '"/><text x="38" y="44" text-anchor="middle">' + val + '/' + target + '</text></svg><span>' + label + '</span>';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label + ' this week: ' + val + ' of ' + target);
  }
  function renderHero() {
    var h = NOW.getHours();
    $('greet').textContent = (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + ', Bambam';
    $('daysLeft').textContent = Math.max(0, diff(TODAY, new Date(2027, 3, 1)));
    var cur = currentWeek(), n = Math.max(1, Math.min(cur, 13)), ph = phaseOf(n), r = weekRange(n);
    var tA = parseInt(ph.apps, 10), tO = parseInt(ph.out, 10);
    var doneA = appsIn(r[0], r[1]); var doneO = outreachFor(n);
    var offers = state.apps.filter(function (a) { return a.status === 'Offer'; }).length;
    var ivs = state.apps.filter(function (a) { return a.status === 'Interview'; }).length;
    var line;
    if (offers) line = 'You have ' + offers + ' offer' + (offers > 1 ? 's' : '') + ' on the table. Time to compare and negotiate.';
    else if (cur < 1) line = 'Fresh start on Monday 21 December. Log the roles already sent so the follow-ups start working.';
    else if (cur > 13) line = 'The 13-week plan has finished. Keep logging roles; the board and follow-ups still work.';
    else if (doneA >= tA) line = 'Week ' + n + ' of 13 · target hit. Lovely work – put the extra time into outreach.';
    else line = 'Week ' + n + ' of 13 · ' + (tA - doneA) + ' more application' + (tA - doneA === 1 ? '' : 's') + ' to hit this week\'s target.';
    $('heroLine').textContent = line;
    var ph = $('heroPhoto');
    if (state.photo) { ph.src = state.photo; ph.hidden = false; ph.alt = 'Bambam'; } else { ph.hidden = true; ph.removeAttribute('src'); }
    $('photoRemove').hidden = !state.photo;
    $('photoAddLabel').firstChild.textContent = state.photo ? 'Change your photo' : 'Add your photo';
    var hi = $('hypeImg');
    if (state.mascot) { hi.src = state.mascot; hi.hidden = false; } else { hi.hidden = true; hi.removeAttribute('src'); }
    $('hypeSvg').toggleAttribute('hidden', !!state.mascot); // SVG elements have no .hidden property
    $('mascotRemove').hidden = !state.mascot;
    renderHype();
  }

  /* ---------- cheer squad ---------- */
  var GENERAL = [
    'This one\'s for you, Bambam. Nobody else gets to want it for you.',
    'Rent, groceries, the life you want: grown-up money takes grown-up effort. One more application.',
    'CAD 100,000 doesn\'t apply for itself. We push, you click Submit.',
    'Future Bambam is already proud of you. Don\'t keep her waiting.',
    'Tired is allowed. Quitting isn\'t. Five minutes, one task.',
    'You\'ve decided harder cases than this. Go.',
    'Every no gets you closer to the yes.',
    'Bills are adulting. So is going after the big salary. You\'ve got this.',
    'Do it for the version of you who\'s already in Canada, paid properly.'
  ];
  var hypeIdx = 0;
  var dayOffset = Math.floor(Date.now() / 86400000) % GENERAL.length;
  function hypeLines() {
    var lines = [];
    var offers = state.apps.filter(function (a) { return a.status === 'Offer'; }).length;
    var ivs = state.apps.filter(function (a) { return a.status === 'Interview'; }).length;
    var due = followDue();
    var cur = currentWeek(), n = Math.max(1, Math.min(cur, 13)), r = weekRange(n);
    var tA = parseInt(phaseOf(n).apps, 10), doneA = appsIn(r[0], r[1]);
    if (offers) lines.push('AN OFFER! We knew it. Now let\'s negotiate that salary up.');
    if (ivs) lines.push('Interview coming! Practise one STAR story out loud today.');
    if (due) lines.push(due + ' follow-up' + (due > 1 ? 's are' : ' is') + ' waiting. Send one before anything else.');
    var fresh = leads.filter(function (l) { return l.found === iso(TODAY); }).length;
    if (fresh) lines.push(fresh + ' new job lead' + (fresh > 1 ? 's' : '') + ' this morning. Pick the best one and go.');
    if (cur >= 1 && cur <= 13 && doneA < tA) lines.push('This week\'s target is ' + tA + '. You\'re on ' + doneA + '. We push, you apply.');
    if (cur >= 1 && cur <= 13 && doneA >= tA) lines.push('Week target smashed! Now send two outreach messages.');
    return lines.concat(GENERAL.slice(dayOffset), GENERAL.slice(0, dayOffset));
  }
  /* On load or after a change, show the most relevant push; tapping cycles through the rest. */
  function renderHype() {
    var lines = hypeLines();
    hypeIdx = 0;
    $('hypeText').textContent = lines[0];
  }
  $('hype').addEventListener('click', function () {
    var lines = hypeLines();
    hypeIdx = (hypeIdx + 1) % lines.length;
    $('hypeText').textContent = lines[hypeIdx];
    var h = $('hype'); h.classList.remove('pop'); void h.offsetWidth; h.classList.add('pop');
  });

  /* ---------- stats ---------- */
  function renderStats() {
    var cur = currentWeek(), n = Math.max(1, Math.min(cur, 13)), ph = phaseOf(n), r = weekRange(n);
    var tA = parseInt(ph.apps, 10), tO = parseInt(ph.out, 10);
    var doneA = appsIn(r[0], r[1]), doneO = outreachFor(n);
    var iv = state.apps.filter(function (a) { return a.status === 'Interview' || a.status === 'Offer'; }).length;
    var offers = state.apps.filter(function (a) { return a.status === 'Offer'; }).length;
    var due = followDue();
    function tile(num, of, label, cls, pct) {
      return '<div class="stat' + (cls ? ' ' + cls : '') + '"><b>' + num + (of != null ? '<small>/' + of + '</small>' : '') + '</b><span>' + label + '</span>' +
        (pct != null ? '<i class="meter"><i style="width:' + Math.min(100, Math.round(pct * 100)) + '%"></i></i>' : '') + '</div>';
    }
    $('stats').innerHTML =
      tile(doneA, tA, 'Applications this week', '', tA ? doneA / tA : 0) +
      tile(doneO, tO, 'Outreach this week', '', tO ? doneO / tO : 0) +
      tile(iv, null, offers ? 'Interviews · ' + offers + ' offer' + (offers > 1 ? 's' : '') : 'Interviews', '') +
      tile(due, null, 'Follow-ups due', due ? 'alert' : '');
  }

  /* ---------- pipeline ---------- */
  function renderPipe() {
    if (!$('pipe')) return;
    var st = ['Interested', 'Applied', 'Screening / assessment', 'Interview', 'Offer'];
    var cnt = st.map(function (s) { return state.apps.filter(function (a) { return a.status === s; }).length; });
    var closed = state.apps.filter(function (a) { return CLOSED.indexOf(a.status) > -1; }).length;
    var mx = Math.max(1, Math.max.apply(null, cnt));
    $('pipe').innerHTML = '<div class="bar"><h3>Pipeline</h3><span class="sub">' + closed + ' closed out (rejected, withdrawn or closed)</span></div>' + st.map(function (s, i) {
      return '<div class="r"><span>' + (s === 'Screening / assessment' ? 'Screening' : s) + '</span><div class="b"><i style="width:' + (cnt[i] / mx * 100) + '%"></i></div><span class="n">' + cnt[i] + '</span></div>';
    }).join('');
  }

  /* ---------- applications ---------- */
  var filterSel = $('filterStatus');
  STATUSES.forEach(function (s) {
    filterSel.insertAdjacentHTML('beforeend', '<option>' + esc(s) + '</option>');
    $('f-status').insertAdjacentHTML('beforeend', '<option>' + esc(s) + '</option>');
  });
  THEMES.forEach(function (t) { $('s-theme').insertAdjacentHTML('beforeend', '<option>' + esc(t) + '</option>'); });
  filterSel.addEventListener('change', renderApps);

  function rank(a) {
    if (flags(a).some(function (x) { return x[0] === 'warn' || x[0] === 'bad'; })) return 0;
    return 1 + ['Offer', 'Interview', 'Screening / assessment', 'Applied', 'Interested', 'Rejected', 'Withdrawn', 'Closed'].indexOf(a.status);
  }
  function setView(v) {
    state.view = v;
    $('viewBoard').setAttribute('aria-pressed', v === 'board');
    $('viewTable').setAttribute('aria-pressed', v !== 'board');
    $('appsBoard').hidden = v !== 'board';
    $('appsTable').hidden = v === 'board';
    filterSel.hidden = v === 'board';
  }
  $('viewBoard').addEventListener('click', function () { setView('board'); renderApps(); save(); });
  $('viewTable').addEventListener('click', function () { setView('table'); renderApps(); save(); });

  var EMPTY_APPS = '<div class="empty"><h3>No roles logged yet</h3><p>Add each role already applied to, with the date applied. Follow-up reminders and the weekly rings start working from that date.</p><button class="primary" type="button" data-add>Add the first role</button></div>';
  function renderApps() {
    setView(state.view);
    renderPipe();
    if (state.view === 'board') return renderBoard();
    var box = $('appsTable');
    var list = state.apps.filter(function (a) { return !filterSel.value || a.status === filterSel.value; });
    if (!state.apps.length) { box.innerHTML = EMPTY_APPS; return; }
    if (!list.length) { box.innerHTML = '<div class="empty">No roles with this status.</div>'; return; }
    list = list.slice().sort(function (a, b) { return rank(a) - rank(b) || String(a.closing || '9').localeCompare(String(b.closing || '9')); });
    var rows = list.map(function (a) {
      var fl = flags(a).map(function (f) { return '<span class="pill ' + f[0] + '">' + esc(f[1]) + '</span>'; }).join('');
      var due = flags(a).some(function (f) { return f[1].indexOf('Follow up due') === 0; });
      var fu = (a.status === 'Applied' && a.applied && !a.followed) ? (due ? '<button class="small" type="button" data-fucopy="' + esc(a.id) + '">Copy follow-up email</button>' : '') + '<button class="small" type="button" data-fu="' + esc(a.id) + '">Mark followed up</button>' : '';
      var link = postingLink(a);
      return '<tr>' +
        '<td class="wide"><b>' + esc(a.role) + '</b><div class="sub">' + esc(a.employer) + (a.location ? ' · ' + esc(a.location) : '') + '</div>' + (link ? '<div class="sub">' + link + '</div>' : '') + '</td>' +
        '<td class="sub" data-l="Track">' + esc(a.track) + '</td>' +
        '<td data-l="Salary"><div style="font-size:13px">' + (esc(a.salary) || '<span class="sub">Not posted</span>') + '</div>' + s100pill(a.s100) + '</td>' +
        '<td data-l="Closes">' + (fmt(a.closing) || '<span class="sub">—</span>') + '</td>' +
        '<td data-l="Applied">' + (fmt(a.applied) || '<span class="sub">—</span>') + '</td>' +
        '<td data-l="Status"><span class="pill ' + statusClass(a.status) + '">' + esc(a.status) + '</span></td>' +
        '<td data-l="Next step">' + (esc(a.next) || '<span class="sub">—</span>') + (a.nextDate ? '<div class="sub">' + fmt(a.nextDate) + '</div>' : '') + '</td>' +
        '<td class="sub" data-l="Contact">' + (esc(a.contact) || '—') + (a.followed ? '<div>Followed up ' + fmt(a.followed) + '</div>' : '') + '</td>' +
        '<td class="wide">' + ((fl || fu) ? '<div class="flags">' + fl + fu + '</div>' : '') + '</td>' +
        '<td class="wide"><button class="small" type="button" data-edit="' + esc(a.id) + '">Edit</button></td>' +
        '</tr>';
    }).join('');
    box.innerHTML = '<table><thead><tr><th>Role</th><th>Track</th><th>Salary</th><th>Closes</th><th>Applied</th><th>Status</th><th>Next step</th><th>Contact</th><th>Flags</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  var COLS = [['Interested', ['Interested']], ['Applied', ['Applied']], ['Screening', ['Screening / assessment']], ['Interview', ['Interview']], ['Offer', ['Offer']], ['Closed out', CLOSED]];
  function renderBoard() {
    var box = $('appsBoard');
    if (!state.apps.length) { box.classList.add('is-empty'); box.innerHTML = EMPTY_APPS; return; }
    box.classList.remove('is-empty');
    box.innerHTML = COLS.map(function (c) {
      var items = state.apps.filter(function (a) { return c[1].indexOf(a.status) > -1; }).sort(function (a, b) { return rank(a) - rank(b); });
      return '<div class="col" data-col="' + esc(c[1][0]) + '"><h3>' + c[0] + '<span>' + items.length + '</span></h3>' + items.map(function (a) {
        var fl = flags(a).map(function (f) { return '<span class="pill ' + f[0] + '">' + esc(f[1]) + '</span>'; }).join('');
        var sel = '<select data-st="' + esc(a.id) + '" aria-label="Move ' + esc(a.role) + '">' + STATUSES.map(function (s) { return '<option' + (s === a.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>';
        return '<div class="card" draggable="true" data-id="' + esc(a.id) + '"><b>' + esc(a.role) + '</b><span class="sub">' + esc(a.employer) + (a.location ? ' · ' + esc(a.location) : '') + '</span>' +
          '<div class="row">' + s100pill(a.s100) + (c[0] === 'Closed out' ? '<span class="pill flat">' + esc(a.status) + '</span>' : '') + fl + '</div>' +
          (flags(a).some(function (f) { return f[1].indexOf('Follow up due') === 0; }) ? '<div class="row"><button class="small" type="button" data-fucopy="' + esc(a.id) + '">Copy follow-up email</button><button class="small ghost" type="button" data-fu="' + esc(a.id) + '">Mark done</button></div>' : '') +
          '<div class="row">' + sel + '<button class="small ghost" type="button" data-edit="' + esc(a.id) + '">Edit</button>' + postingLink(a, 'sub') + '</div></div>';
      }).join('') + '</div>';
    }).join('');
  }
  function moveTo(id, status) {
    var a = findApp(id); if (!a || a.status === status) return;
    var cel = status === 'Interview' || status === 'Offer';
    a.status = status;
    if (status === 'Applied' && !a.applied) a.applied = iso(TODAY);
    commit(cel);
  }
  var dragId = null;
  var boardEl = $('appsBoard');
  boardEl.addEventListener('dragstart', function (e) { var c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; c.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', dragId); } catch (_) { } });
  boardEl.addEventListener('dragend', function (e) { var c = e.target.closest('.card'); if (c) c.classList.remove('dragging'); boardEl.querySelectorAll('.over').forEach(function (x) { x.classList.remove('over'); }); });
  boardEl.addEventListener('dragover', function (e) { var col = e.target.closest('.col'); if (!col || !dragId) return; e.preventDefault(); boardEl.querySelectorAll('.over').forEach(function (x) { if (x !== col) x.classList.remove('over'); }); col.classList.add('over'); });
  boardEl.addEventListener('drop', function (e) {
    var col = e.target.closest('.col'); if (!col || !dragId) return; e.preventDefault();
    var id = dragId; dragId = null; var target = col.dataset.col; var a = findApp(id);
    if (target === 'Rejected' && a && CLOSED.indexOf(a.status) > -1) return renderBoard();
    moveTo(id, target);
  });
  boardEl.addEventListener('change', function (e) { if (e.target.dataset.st) moveTo(e.target.dataset.st, e.target.value); });

  /* ---------- apply soon: anything closing in the next 3 days ---------- */
  function renderSoon() {
    var box = $('soon'), items = [];
    state.apps.forEach(function (a) {
      if (a.status !== 'Interested' || !parse(a.closing)) return;
      var d = diff(TODAY, parse(a.closing)); if (d >= 0 && d <= 3) items.push({ d: d, role: a.role, employer: a.employer, link: a.link, appId: a.id });
    });
    leads.forEach(function (l) {
      if (!parse(l.closing)) return;
      var d = diff(TODAY, parse(l.closing)); if (d >= 0 && d <= 3) items.push({ d: d, role: l.role, employer: l.employer, link: l.link, leadId: l.id });
    });
    if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
    items.sort(function (a, b) { return a.d - b.d; });
    box.hidden = false;
    box.innerHTML = '<div class="soon-head"><b>Apply soon</b><span class="sub">Closing in the next 3 days</span></div>' + items.map(function (it) {
      var u = safeUrl(it.link);
      return '<div class="soon-item"><span class="pill bad">' + (it.d === 0 ? 'Today' : it.d === 1 ? 'Tomorrow' : it.d + ' days') + '</span>' +
        '<span class="soon-role"><b>' + esc(it.role) + '</b> <span class="sub">' + esc(it.employer) + (it.leadId ? ' · job lead' : '') + '</span></span>' +
        (u ? '<a class="small-link" href="' + esc(u) + '" target="_blank" rel="noopener">Posting ↗</a>' : '') +
        (it.leadId ? '<button class="small" type="button" data-lead-prep="' + esc(it.leadId) + '">Prep with Claude</button>' : '<button class="small" type="button" data-edit="' + esc(it.appId) + '">Open</button>') + '</div>';
    }).join('');
  }
  $('soon').addEventListener('click', function (e) {
    var t = e.target.closest('button[data-lead-prep]'); if (!t) return;
    var l = leads.find(function (x) { return x.id === t.dataset.leadPrep; }); if (l) copyToClaude(leadPrepPrompt(l), t);
  });

  /* ---------- job leads ---------- */
  async function loadLeads() {
    var r;
    try { r = await sb.from('leads').select('id,link,status,found,closing,data').eq('status', 'new').order('found', { ascending: false }).limit(200); }
    catch (e) { r = { error: e }; }
    if (r.error) {
      leadsStatus = /does not exist|schema cache|relation/i.test(r.error.message || '') ? 'missing' : 'error';
      leads = [];
    } else {
      leadsStatus = 'ok';
      leads = (r.data || []).map(function (row) {
        var d = row.data || {};
        return { id: row.id, link: row.link, found: row.found, closing: row.closing || '', role: d.role || '', employer: d.employer || '', location: d.location || '', track: TRACKS.indexOf(d.track) > -1 ? d.track : TRACKS[0], salary: d.salary || '', s100: ['Yes', 'No', 'Unknown'].indexOf(d.s100) > -1 ? d.s100 : 'Unknown', source: d.source || '', note: d.note || '', fit: Math.max(0, Math.min(5, parseInt(d.fit, 10) || 0)), why: d.why || '' };
      });
      // Hide near-duplicates: same role and employer as another lead (keep the first) or as a role already in Applications.
      var seen = {};
      state.apps.forEach(function (a) { seen[dupKey(a)] = 1; });
      leads = leads.filter(function (l) { var k = dupKey(l); if (seen[k]) return false; seen[k] = 1; return true; });
    }
    renderLeads(); renderHero(); renderSoon();
  }
  function dupKey(x) {
    var norm = function (t) { return String(t || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); };
    return norm(x.role) + '|' + norm(x.employer).split(' ').slice(0, 4).join(' ');
  }
  function fitPill(n) {
    if (!n) return '';
    return '<span class="fit fit' + n + '" title="Fit ' + n + ' out of 5"><b>' + n + '</b>/5 fit</span>';
  }
  function renderLeads() {
    var box = $('leadsTable');
    $('leadsTab').textContent = 'Job leads' + (leads.length ? ' (' + leads.length + ')' : '');
    if (leadsStatus === 'missing' || leadsStatus === 'idle') {
      box.innerHTML = '<div class="empty"><h3>Job leads aren\'t switched on yet</h3><p>Once the daily search is connected, new live postings across Canada land here every morning.</p></div>'; return;
    }
    if (leadsStatus === 'error') {
      box.innerHTML = '<div class="empty"><h3>Couldn\'t load job leads</h3><p>Check your connection, then come back to this tab.</p></div>'; return;
    }
    if (!leads.length) {
      box.innerHTML = '<div class="empty"><h3>No new leads right now</h3><p>The daily search adds matching live postings every morning. Each one shows the posted salary and closing date, and a role only counts as 100k+ when the posted range supports it.</p></div>'; return;
    }
    var L = leads.slice().sort(function (a, b) { return (b.fit - a.fit) || String(b.found).localeCompare(String(a.found)) || String(a.closing || '9').localeCompare(String(b.closing || '9')); });
    box.innerHTML = '<div class="leadlist">' + L.map(function (l) {
      var cl = '';
      if (parse(l.closing)) { var left = diff(TODAY, parse(l.closing)); cl = left < 0 ? ' <span class="pill bad">Closed</span>' : left <= 3 ? ' <span class="pill bad">' + (left === 0 ? 'closes today' : left + ' d left') + '</span>' : ''; }
      var isNew = l.found === iso(TODAY) ? '<span class="pill">New today</span>' : '';
      var u = safeUrl(l.link);
      var meta = [esc(l.employer), l.location ? esc(l.location) : '', l.closing ? 'Closes ' + fmt(l.closing) : 'No closing date', 'Found ' + fmt(l.found)].filter(Boolean).join(' · ');
      return '<article class="lead">' +
        '<div class="lead-top">' + (fitPill(l.fit) || '') + '<h3>' + esc(l.role) + '</h3>' + isNew + '</div>' +
        '<div class="lead-meta sub">' + meta + cl + '</div>' +
        '<div class="lead-money">' + (esc(l.salary) || '<span class="sub">Salary not posted</span>') + ' ' + s100pill(l.s100) + '<span class="sub"> · ' + esc(l.track) + '</span></div>' +
        (l.why ? '<p class="why">' + esc(l.why) + '</p>' : '') +
        (l.note ? '<p class="lead-note sub">' + esc(l.note) + '</p>' : '') +
        '<div class="lead-actions">' +
          '<button class="small primary" type="button" data-lead-add="' + esc(l.id) + '">Add to applications</button>' +
          '<button class="small" type="button" data-lead-prep="' + esc(l.id) + '">Prep with Claude</button>' +
          (u ? '<a class="small-link" href="' + esc(u) + '" target="_blank" rel="noopener">Posting ↗</a>' : '') +
          '<button class="small ghost" type="button" data-lead-dis="' + esc(l.id) + '">Dismiss</button>' +
        '</div></article>';
    }).join('') + '</div>';
  }
  async function setLeadStatus(id, status) {
    var r;
    try { r = await sb.from('leads').update({ status: status }).eq('id', id).eq('user_id', user.id); } catch (e) { r = { error: e }; }
    return !r.error;
  }
  $('leadsTable').addEventListener('click', async function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.leadPrep) { var lp = leads.find(function (x) { return x.id === t.dataset.leadPrep; }); if (lp) copyToClaude(leadPrepPrompt(lp), t); return; }
    var id = t.dataset.leadAdd || t.dataset.leadDis; if (!id) return;
    var l = leads.find(function (x) { return x.id === id; }); if (!l) return;
    t.disabled = true;
    if (t.dataset.leadAdd) {
      if (!(await setLeadStatus(id, 'added'))) { t.disabled = false; saveEl.textContent = 'Couldn\'t add that lead – try again'; return; }
      state.apps.push({ id: uid('r'), role: l.role, employer: l.employer, location: l.location, track: l.track, status: 'Interested', link: safeUrl(l.link), salary: l.salary, s100: l.s100, closing: parse(l.closing) ? l.closing : '', applied: '', next: '', nextDate: '', contact: '', followed: '', notes: l.note });
      leads = leads.filter(function (x) { return x.id !== id; });
      commit(false);
      saveEl.textContent = 'Added to Applications';
    } else {
      if (!(await setLeadStatus(id, 'dismissed'))) { t.disabled = false; saveEl.textContent = 'Couldn\'t dismiss that lead – try again'; return; }
      leads = leads.filter(function (x) { return x.id !== id; });
      renderLeads(); renderHero(); renderSoon();
    }
  });

  /* ---------- copy to Claude ---------- */
  var CANDIDATE = 'About me: my recent experience is as a Land Analyst with the Government of Alberta, plus earlier work as a Business Analyst and as an Adjudicator. I\'m a permanent resident of Canada looking for a role paying CAD 100,000+ starting around February 2027.';
  function copyPlain(text, btn, done) {
    function fallback() {
      $('copyTitle').textContent = 'Copy this message'; $('copyLede').textContent = 'Your browser didn\'t allow automatic copying. Select all the text below and copy it.';
      $('copyClaudeLink').hidden = true; $('copyText').value = text; $('copyDlg').showModal(); $('copyText').select();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (btn) { var t = btn.textContent; btn.textContent = 'Copied!'; setTimeout(function () { btn.textContent = t; }, 2000); }
        saveEl.textContent = done || 'Copied – paste it into your message';
      }, fallback);
    } else fallback();
  }
  function copyToClaude(text, btn) {
    $('copyTitle').textContent = 'Copy this into Claude'; $('copyLede').textContent = 'Your browser didn\'t allow automatic copying. Select all the text below, copy it, then paste it into Claude.'; $('copyClaudeLink').hidden = false;
    var opened = window.open('https://claude.ai/new', '_blank', 'noopener');
    function fallback() { $('copyText').value = text; $('copyDlg').showModal(); $('copyText').select(); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (btn) { var t = btn.textContent; btn.textContent = 'Copied! Paste into Claude'; setTimeout(function () { btn.textContent = t; }, 2500); }
        saveEl.textContent = opened ? 'Copied – paste it into the Claude tab' : 'Copied – open Claude and paste it';
      }, fallback);
    } else fallback();
  }
  function storyText(st) {
    return (st.title ? 'Title: ' + st.title + '\n' : '') + 'Theme: ' + (st.theme || '') + '\nSituation: ' + (st.s || '') + '\nTask: ' + (st.t || '') + '\nAction: ' + (st.a || '') + '\nResult: ' + (st.r || '');
  }
  function storyPrompt(st) {
    return 'Please polish this interview story for me. I\'m applying for senior roles in Canada (business analysis, land and regulatory, adjudication and tribunals, policy). ' + CANDIDATE + '\n\n' +
      'Rules:\n- Keep every fact true. Don\'t add experience, numbers, names or results I haven\'t given. If something important is missing (like a measurable result), ask me a question instead of inventing it.\n' +
      '- Make it clear, specific and confident, in first person, about 200–250 words in total, suitable for a Canadian public-sector or behavioural interview.\n' +
      '- Put the weight on the Action and Result, and say what I personally did.\n\n' +
      'Reply ONLY in exactly this format so I can paste it back into my tracker:\nTitle: ...\nSituation: ...\nTask: ...\nAction: ...\nResult: ...\n\nMy story:\n' + storyText(st);
  }
  function roleText(a) {
    return 'Role: ' + (a.role || '') + '\nEmployer: ' + (a.employer || '') + (a.location ? '\nLocation: ' + a.location : '') + (a.salary ? '\nPosted salary: ' + a.salary : '') + (a.link ? '\nPosting: ' + safeUrl(a.link) : '') + (a.next ? '\nNext step: ' + a.next + (a.nextDate ? ' on ' + a.nextDate : '') : '') + (a.notes ? '\nMy notes: ' + a.notes : '');
  }
  function prepPrompt(a) {
    var stories = state.stories.length ? state.stories.map(function (st, i) { return '[' + (i + 1) + '] ' + storyText(st); }).join('\n\n') : '(none saved yet)';
    return 'Help me prepare for this interview. ' + CANDIDATE + '\n\n' + roleText(a) + (a.prep ? '\nMy prep notes so far: ' + a.prep : '') + '\n\n' +
      'Please:\n1. If you can open the posting link, read it; if not, ask me to paste the job ad.\n2. List the 8 questions I\'m most likely to be asked, based on the role\'s essential criteria.\n3. For each, say which of my stories below fits best (by number), or tell me a story is missing.\n4. Suggest 3 smart questions for me to ask them.\n5. Then offer to run a mock interview, one question at a time, with honest feedback.\n\n' +
      'Use only my real experience and the stories below. Don\'t invent facts about me.\n\nMy stories:\n' + stories;
  }
  function leadPrepPrompt(l) {
    var stories = state.stories.length ? state.stories.map(function (st, i) { return '[' + (i + 1) + '] ' + storyText(st); }).join('\n\n') : '(none saved yet)';
    return 'Help me apply for this job. ' + CANDIDATE + '\n\n' +
      'Role: ' + l.role + '\nEmployer: ' + l.employer + (l.location ? '\nLocation: ' + l.location : '') + (l.salary ? '\nPosted salary: ' + l.salary : '') + (l.closing ? '\nCloses: ' + l.closing : '') + '\nPosting: ' + safeUrl(l.link) + (l.note ? '\nNotes: ' + l.note : '') + '\n\n' +
      'Please:\n1. Open the posting if you can; if not, ask me to paste the job ad. List its essential and asset qualifications.\n' +
      '2. Ask me to paste my CV, then show each essential qualification with my matching evidence, and flag any gaps honestly.\n' +
      '3. Draft a one-page cover letter (about 350 words, Canadian English) using only my real experience.\n' +
      '4. If it\'s a government posting with screening questions, draft an answer to each in STAR format (situation, task, action, result), 150–250 words each, using my stories below where they fit.\n\n' +
      'Never invent experience, numbers, dates or qualifications. If something is missing, ask me instead.\n\nMy stories:\n' + stories;
  }
  function coverPrompt(a) {
    return 'Help me write a tailored cover letter for this role. ' + CANDIDATE + '\n\n' + roleText(a) + '\n\n' +
      'Before you write anything, ask me to paste (1) the full job ad if you can\'t open the link, and (2) my CV. Then:\n' +
      '- Write a one-page cover letter (about 350 words) in Canadian English that matches my real experience to the essential criteria.\n' +
      '- Use only facts from my CV and what I tell you. Never invent experience, numbers or qualifications; if something the role needs is missing, tell me rather than covering it up.\n' +
      '- Professional, warm and confident tone. No clichés.\n- After the letter, list each essential criterion with the evidence from my CV that meets it, and flag any gaps.';
  }
  $('storyAI').addEventListener('click', function () {
    var st = { theme: $('s-theme').value, title: $('s-title').value.trim(), s: $('s-s').value.trim(), t: $('s-t').value.trim(), a: $('s-a').value.trim(), r: $('s-r').value.trim() };
    if (!st.s && !st.a && !st.r) { $('storyFillMsg').textContent = 'Write a rough version of your story first, then copy it for Claude.'; return; }
    copyToClaude(storyPrompt(st), this);
  });
  $('storyFill').addEventListener('click', function () {
    var txt = $('storyPaste').value, msg = $('storyFillMsg');
    function grab(label) {
      var m = txt.match(new RegExp('(?:^|\\n)\\s*\\**' + label + '\\**\\s*:\\s*\\**\\s*([\\s\\S]*?)(?=\\n\\s*\\**(?:Title|Situation|Task|Action|Result)\\**\\s*:|$)', 'i'));
      return m ? m[1].trim() : null;
    }
    var parts = { title: grab('Title'), s: grab('Situation'), t: grab('Task'), a: grab('Action'), r: grab('Result') };
    if (parts.r) parts.r = parts.r.split(/\n\s*\n/)[0].trim(); // drop Claude's sign-off after the story
    if (parts.title) parts.title = parts.title.split('\n')[0].trim();
    if (!parts.s && !parts.a && !parts.r) { msg.textContent = 'Couldn\'t find Situation, Task, Action and Result in that text. Paste Claude\'s whole reply.'; return; }
    if (parts.title) $('s-title').value = parts.title;
    if (parts.s) $('s-s').value = parts.s; if (parts.t) $('s-t').value = parts.t; if (parts.a) $('s-a').value = parts.a; if (parts.r) $('s-r').value = parts.r;
    $('storyPaste').value = ''; msg.textContent = 'Done. Check it reads like you, then tap Save story.';
  });
  $('coverAI').addEventListener('click', function () {
    var a = {}; APP_FIELDS.forEach(function (k) { a[k] = $('f-' + k).value.trim(); });
    if (!a.role) { $('f-role').focus(); return; }
    copyToClaude(coverPrompt(a), this);
  });

  /* ---------- networking: outreach log and message scripts ---------- */
  var SCRIPTS = [
    ['Recruiter', 'Hi [Name],\n\nI\'m based in Canada and looking for my next role at senior level: business analysis, land and regulatory, or tribunal and adjudication work. Most recently I was a Land Analyst with the Government of Alberta, and before that I worked as a Business Analyst and as an Adjudicator.\n\nI\'m open to relocating anywhere in Canada and can start straight away. Are you recruiting for anything like that, or is there a colleague I should speak to? I\'m happy to send my CV.\n\nThanks,\nBambam'],
    ['Hiring manager (after applying)', 'Hi [Name],\n\nI\'ve just applied for the [Role] position at [Organisation] and wanted to introduce myself. My background combines land analysis with the Government of Alberta, business analysis and adjudication, and [one thing from the posting] stood out to me because [why it matches your experience].\n\nIf it would help, I\'d be glad to have a short call about what you\'re looking for.\n\nBest regards,\nBambam'],
    ['Former colleague', 'Hi [Name],\n\nI hope you\'re well. I\'m looking for my next role, ideally a senior BA, land/regulatory or adjudication position, anywhere in Canada. If you hear of anything, or know someone I should talk to, I\'d really appreciate an introduction. I\'m happy to return the favour any time.\n\nThanks so much,\nBambam'],
    ['Alumni or informational chat', 'Hi [Name],\n\nI came across your profile and saw you work in [area] at [Organisation]. I\'m exploring roles in that space and would value 15 minutes of your perspective on how your team hires and what skills matter most. No pressure at all if you\'re busy.\n\nThank you,\nBambam'],
    ['Thank you after an interview', 'Hi [Name],\n\nThank you for taking the time to meet with me today about the [Role] position. I enjoyed hearing about [something specific from the conversation], and it confirmed my interest in the role. I\'m confident my experience in [relevant skill] would help the team [goal they mentioned].\n\nPlease let me know if you need anything else from me.\n\nBest regards,\nBambam']
  ];
  function renderNet() {
    var cur = currentWeek(), n = Math.max(1, Math.min(cur, 13)), r = weekRange(n);
    var cnt = loggedIn(r[0], r[1]), target = parseInt(phaseOf(n).out, 10);
    $('netWeek').textContent = cnt + ' of ' + target + ' logged this week';
    $('netTab').textContent = 'Networking' + (state.outreach.length ? ' (' + state.outreach.length + ')' : '');
    var L = state.outreach.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    $('netList').innerHTML = L.length ? '<div class="netlist">' + L.map(function (o) {
      var fd = parse(o.follow), due = fd && diff(TODAY, fd) <= 0 && !o.followed;
      return '<div class="netrow"><div class="netmain"><b>' + esc(o.name) + '</b>' + (o.org ? ' <span class="sub">· ' + esc(o.org) + '</span>' : '') +
        '<div class="sub">' + esc(o.kind || '') + ' · ' + esc(o.channel || '') + ' · ' + fmt(o.date) + (o.follow ? ' · follow up ' + fmt(o.follow) : '') + '</div>' +
        (o.note ? '<div class="sub">' + esc(o.note) + '</div>' : '') + '</div>' +
        '<div class="netact">' + (due ? '<span class="pill warn">Follow up due</span><button class="small" type="button" data-net-done="' + esc(o.id) + '">Done</button>' : (o.followed ? '<span class="pill flat">Followed up</span>' : '')) +
        '<button class="small ghost" type="button" data-net-del="' + esc(o.id) + '">Remove</button></div></div>';
    }).join('') + '</div>' : '<div class="empty"><h3>No messages logged yet</h3><p>Log every recruiter, hiring manager or contact you message. Your weekly outreach number fills in automatically.</p></div>';
    if (!$('scripts').children.length) {
      $('scripts').innerHTML = SCRIPTS.map(function (sc, i) {
        return '<div class="script"><div class="bar"><b>' + esc(sc[0]) + '</b><button class="small" type="button" data-script="' + i + '">Copy</button></div><p>' + esc(sc[1]).replace(/\n/g, '<br>') + '</p></div>';
      }).join('');
    }
  }
  $('netForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var o = { id: uid('o'), name: $('n-name').value.trim(), org: $('n-org').value.trim(), kind: $('n-kind').value, channel: $('n-channel').value, date: $('n-date').value || iso(TODAY), follow: $('n-follow').value, note: $('n-note').value.trim() };
    if (!o.name) { $('n-name').focus(); return; }
    state.outreach.push(o);
    ['n-name', 'n-org', 'n-note', 'n-follow', 'n-date'].forEach(function (id) { $(id).value = ''; });
    commit(false); saveEl.textContent = 'Message logged';
  });
  $('tab-net').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.script) copyPlain(SCRIPTS[+t.dataset.script][1], t);
    else if (t.dataset.netDel) { state.outreach = state.outreach.filter(function (o) { return o.id !== t.dataset.netDel; }); commit(false); }
    else if (t.dataset.netDone) { var o = state.outreach.find(function (x) { return x.id === t.dataset.netDone; }); if (o) { o.followed = iso(TODAY); commit(false); } }
  });

  /* ---------- follow-up email for an application ---------- */
  function followupText(a) {
    return 'Subject: Following up on my application – ' + (a.role || 'the role') + '\n\nHi [Name],\n\nI applied for the ' + (a.role || '[Role]') + ' position at ' + (a.employer || '[Organisation]') + (parse(a.applied) ? ' on ' + fmt(a.applied) : '') + ' and wanted to follow up. I\'m still very interested in the role, and my background in land analysis with the Government of Alberta, business analysis and adjudication fits what you\'re looking for.\n\nIs there anything else I can send to help with your review? I\'d welcome the chance to talk about how I could contribute.\n\nThank you for your time,\nBambam';
  }

  /* ---------- prep ---------- */
  function renderPrep() {
    var iv = state.apps.filter(function (a) { return a.status === 'Interview' || a.status === 'Screening / assessment'; }).sort(function (a, b) { return String(a.nextDate || '9').localeCompare(String(b.nextDate || '9')); });
    $('ivList').innerHTML = iv.length ? iv.map(function (a) {
      var d = parse(a.nextDate) ? diff(TODAY, parse(a.nextDate)) : null;
      var when = a.nextDate ? '<span class="pill ' + (d !== null && d <= 3 && d >= 0 ? 'warn' : 'lilac') + '">' + esc(a.next || 'Next step') + ' · ' + fmt(a.nextDate) + (d !== null && d >= 0 ? ' (' + (d === 0 ? 'today' : d + ' d') + ')' : '') + '</span>' : '<span class="pill flat">No date set</span>';
      return '<div class="ivc"><div><h3>' + esc(a.role) + '</h3><span class="sub">' + esc(a.employer) + '</span></div><div>' + when + '</div>' +
        '<div class="row"><button class="small" type="button" data-iai="' + esc(a.id) + '">Prep with Claude</button></div>' +
        '<label>Prep notes<textarea class="inp" id="prep-' + esc(a.id) + '" data-prep="' + esc(a.id) + '" placeholder="Stories to use, questions to ask, criteria to cover">' + esc(a.prep || '') + '</textarea></label></div>';
    }).join('') : '<div class="note"><b>No interviews yet.</b><span class="sub">Roles moved to Screening or Interview appear here with their dates and a space for prep notes.</span></div>';
    var groups = THEMES.map(function (t) { return [t, state.stories.filter(function (s) { return s.theme === t; })]; });
    $('storyList').innerHTML = state.stories.length ? groups.filter(function (g) { return g[1].length; }).map(function (g) {
      return '<details class="theme" open><summary>' + esc(g[0]) + '<span class="pill lilac">' + g[1].length + '</span></summary>' + g[1].map(function (s) {
        return '<div class="story"><div class="bar"><h3>' + esc(s.title) + '</h3><div class="tools"><button class="small ghost" type="button" data-sai="' + esc(s.id) + '">Polish with Claude</button><button class="small ghost" type="button" data-sedit="' + esc(s.id) + '">Edit</button><button class="small ghost" type="button" data-sdel="' + esc(s.id) + '">Delete</button></div></div>' +
          '<dl><dt>S</dt><dd>' + esc(s.s) + '</dd><dt>T</dt><dd>' + esc(s.t) + '</dd><dt>A</dt><dd>' + esc(s.a) + '</dd><dt>R</dt><dd>' + esc(s.r) + '</dd></dl></div>';
      }).join('') + '</details>';
    }).join('') : '<div class="note"><b>No stories yet.</b><span class="sub">Aim for at least one real example per theme: land files, consultation, requirements, process improvement, hard decisions, written reasons and procedural fairness.</span></div>';
  }
  $('ivList').addEventListener('input', function (e) { var id = e.target.dataset.prep; if (!id) return; var a = findApp(id); if (a) { a.prep = e.target.value; save(); } });
  var editingStory = null;
  function resetStory() { editingStory = null; $('storyForm').reset(); $('storyMode').textContent = 'New story'; $('storyCancel').hidden = true; }
  $('storyCancel').addEventListener('click', resetStory);
  $('storyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var rec = { theme: $('s-theme').value, title: $('s-title').value.trim(), s: $('s-s').value.trim(), t: $('s-t').value.trim(), a: $('s-a').value.trim(), r: $('s-r').value.trim() };
    if (!rec.title) { $('s-title').focus(); return; }
    if (editingStory) { var s = state.stories.find(function (x) { return x.id === editingStory; }); if (s) Object.assign(s, rec); }
    else { rec.id = uid('s'); state.stories.push(rec); }
    resetStory(); commit(false);
  });

  /* ---------- wins ---------- */
  function renderWins() {
    $('winsTab').textContent = 'Wins' + (state.wins.length ? ' (' + state.wins.length + ')' : '');
    var W = state.wins.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    $('winList').innerHTML = W.length ? W.map(function (w) {
      return '<div class="win"><p>' + esc(w.text) + '</p><div class="bar"><span>' + fmt(w.date) + '</span><button class="small ghost" type="button" data-wdel="' + esc(w.id) + '">Remove</button></div></div>';
    }).join('') : '<div class="note"><b>The first win goes here.</b><span class="sub">A reply from a recruiter counts. So does a strong application sent on a hard day.</span></div>';
  }
  $('winForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('winText').value.trim(); if (!t) return;
    state.wins.push({ id: uid('w'), date: iso(TODAY), text: t }); $('winText').value = ''; commit(true);
  });

  /* ---------- role dialog ---------- */
  var dlg = $('dlg'), form = $('appForm'), editing = null, delArmed = false;
  function openForm(a) {
    editing = a ? a.id : null;
    $('dlgTitle').textContent = a ? 'Edit role' : 'Add role';
    APP_FIELDS.forEach(function (k) { $('f-' + k).value = a ? (a[k] || '') : ''; });
    if (!a) { $('f-status').value = 'Applied'; $('f-s100').value = 'Unknown'; $('f-track').selectedIndex = 0; $('f-applied').value = iso(TODAY); }
    $('delBtn').hidden = !a; $('delConfirm').hidden = true; delArmed = false;
    $('coverBox').hidden = false;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  var sdelArmed = null;
  document.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    var d = t.dataset;
    if (t.id === 'addBtn' || t.hasAttribute('data-add')) openForm(null);
    else if (d.edit) { var ea = findApp(d.edit); if (ea) openForm(ea); }
    else if (d.fucopy) { var fa = findApp(d.fucopy); if (fa) copyPlain(followupText(fa), t, 'Follow-up copied – paste it into an email, then tap Mark followed up'); }
    else if (d.fu) { var a = findApp(d.fu); if (a) { a.followed = iso(TODAY); commit(false); } }
    else if (d.wdel) { state.wins = state.wins.filter(function (w) { return w.id !== d.wdel; }); commit(false); }
    else if (d.sai) {
      var sa = state.stories.find(function (x) { return x.id === d.sai; }); if (!sa) return;
      editingStory = sa.id;
      $('s-theme').value = sa.theme; $('s-title').value = sa.title || ''; $('s-s').value = sa.s || ''; $('s-t').value = sa.t || ''; $('s-a').value = sa.a || ''; $('s-r').value = sa.r || '';
      $('storyMode').textContent = 'Editing: ' + sa.title; $('storyCancel').hidden = false;
      copyToClaude(storyPrompt(sa), t);
      $('storyPaste').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    else if (d.iai) { var ia = findApp(d.iai); if (ia) copyToClaude(prepPrompt(ia), t); }
    else if (d.sedit) {
      var s = state.stories.find(function (x) { return x.id === d.sedit; }); if (!s) return; editingStory = s.id;
      $('s-theme').value = s.theme; $('s-title').value = s.title || ''; $('s-s').value = s.s || ''; $('s-t').value = s.t || ''; $('s-a').value = s.a || ''; $('s-r').value = s.r || '';
      $('storyMode').textContent = 'Editing: ' + s.title; $('storyCancel').hidden = false; $('storyForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    else if (d.sdel) {
      if (sdelArmed !== d.sdel) { sdelArmed = d.sdel; t.textContent = 'Click again to delete'; return; }
      state.stories = state.stories.filter(function (x) { return x.id !== d.sdel; }); sdelArmed = null; commit(false);
    }
  });
  $('cancelBtn').addEventListener('click', function () { dlg.close(); });
  $('delBtn').addEventListener('click', function () {
    if (!delArmed) { delArmed = true; $('delConfirm').hidden = false; return; }
    state.apps = state.apps.filter(function (a) { return a.id !== editing; }); dlg.close(); commit(false);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var rec = {}; APP_FIELDS.forEach(function (k) { rec[k] = $('f-' + k).value.trim(); });
    if (!rec.role || !rec.employer) { (rec.role ? $('f-employer') : $('f-role')).focus(); return; }
    if (rec.status === 'Applied' && !rec.applied) rec.applied = iso(TODAY);
    var cel = false;
    if (editing) { var a = findApp(editing); if (!a) return dlg.close(); cel = (rec.status === 'Interview' || rec.status === 'Offer') && a.status !== rec.status; Object.assign(a, rec); }
    else { rec.id = uid('r'); cel = rec.status === 'Interview' || rec.status === 'Offer'; state.apps.push(rec); }
    dlg.close(); commit(cel);
  });

  /* ---------- plan ---------- */
  function renderPlan() {
    var rows = '';
    PH.forEach(function (p) {
      rows += '<tr class="phase"><td colspan="6">Weeks ' + p.w[0] + '–' + p.w[1] + ' · ' + p.name + ' <span class="sub">— ' + p.focus + '</span></td></tr>';
      for (var n = p.w[0]; n <= p.w[1]; n++) {
        var r = weekRange(n), s = r[0], e = r[1], k = 'W' + n;
        var cnt = appsIn(s, e);
        var wk = state.weeks[k] || {};
        var lo = parseInt(p.apps, 10), past = TODAY > e, cur = TODAY >= s && TODAY <= e;
        var pill = past ? (cnt >= lo ? '<span class="pill good">On target</span>' : '<span class="pill bad">Behind</span>') : cur ? '<span class="pill warn">This week</span>' : '<span class="pill flat">Upcoming</span>';
        rows += '<tr><td><b>' + k + '</b><div class="sub">' + fmt(s) + '–' + fmt(e) + '</div></td>' +
          '<td>' + pill + '</td>' +
          '<td>' + cnt + ' <span class="sub">/ ' + p.apps + '</span></td>' +
          '<td><input class="weekin" type="number" min="0" inputmode="numeric" id="out-' + k + '" aria-label="Outreach sent ' + k + '" value="' + (wk.out != null ? wk.out : '') + '" placeholder="' + loggedIn(s, e) + '"> <span class="sub">/ ' + p.out + (loggedIn(s, e) ? ' · ' + loggedIn(s, e) + ' logged' : '') + '</span></td>' +
          '<td><input class="weekin" type="number" min="0" inputmode="numeric" id="int-' + k + '" aria-label="Interviews ' + k + '" value="' + (wk.int != null ? wk.int : '') + '"></td>' +
          '<td><input class="notein" id="note-' + k + '" aria-label="Note ' + k + '" placeholder="One change for next week" value="' + esc(wk.note || '') + '"></td></tr>';
      }
    });
    var pre = state.apps.filter(function (a) { var d = parse(a.applied); return d && d < W1; }).length;
    $('planTable').innerHTML = '<thead><tr><th>Week</th><th>Status</th><th>Applied</th><th>Outreach</th><th>Interviews</th><th>Sunday note</th></tr></thead><tbody>' +
      (pre ? '<tr><td colspan="6" class="sub">' + pre + ' application' + (pre > 1 ? 's' : '') + ' sent before 21 Dec</td></tr>' : '') + rows + '</tbody>';
  }
  $('planTable').addEventListener('change', function (e) {
    var m = e.target.id.match(/^(out|int|note)-(W\d+)$/); if (!m) return;
    var w = state.weeks[m[2]] = state.weeks[m[2]] || {};
    w[m[1]] = m[1] === 'note' ? e.target.value.trim() : (e.target.value === '' ? null : Math.max(0, +e.target.value || 0));
    renderHero(); save();
  });

  /* ---------- weekly split ---------- */
  var SPLIT = [['Targeted applications', '5–8 tailored applications', 40], ['Networking and recruiters', 'Outreach and follow-ups', 25], ['Interview preparation', 'STAR stories, mock interviews', 20], ['Tracking and admin', 'Update this app, Sunday review', 10], ['Learning', 'Only if it improves the odds', 5]];
  function renderSplit() {
    var total = state.mode === 'emp' ? 15 : 28;
    $('modeEmp').setAttribute('aria-pressed', state.mode === 'emp');
    $('modeFree').setAttribute('aria-pressed', state.mode !== 'emp');
    $('splitRows').innerHTML = SPLIT.map(function (s) {
      var h = Math.round(total * s[2] / 10) / 10;
      return '<div class="row"><div class="lbl"><b>' + s[0] + '</b><span>' + s[1] + '</span></div><div class="track"><i style="width:' + (s[2] * 2.5) + '%"></i></div><div class="hrs">' + s[2] + '% · ' + h + ' h</div></div>';
    }).join('');
  }
  $('modeEmp').addEventListener('click', function () { state.mode = 'emp'; commit(false); });
  $('modeFree').addEventListener('click', function () { state.mode = 'free'; commit(false); });

  /* ---------- tabs ---------- */
  var TABS = ['apps', 'leads', 'prep', 'net', 'wins', 'plan', 'week'];
  function route() {
    var t = (location.hash || '#apps').slice(1); if (TABS.indexOf(t) < 0) t = 'apps';
    TABS.forEach(function (x) { $('tab-' + x).hidden = x !== t; });
    document.querySelectorAll('.tabs a').forEach(function (a) { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  window.addEventListener('hashchange', route);

  function renderAll() { applyMode(); renderHero(); renderStats(); renderApps(); renderSoon(); renderLeads(); renderPrep(); renderNet(); renderWins(); renderPlan(); renderSplit(); }

  /* ---------- bright / dark ---------- */
  // state.mode2: 'light' | 'dark'; unset = follow the device. (state.mode is the employed/not-employed hours toggle.)
  function applyMode() {
    var m = state.mode2;
    if (m) document.documentElement.dataset.mode = m; else delete document.documentElement.dataset.mode;
    try { if (m) localStorage.setItem('bbh-mode', m); else localStorage.removeItem('bbh-mode'); } catch (e) { }
    var dark = m ? m === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('#modes button').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.mode === 'dark') === dark); });
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#fcf6fa';
  }
  $('modes').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    state.mode2 = b.dataset.mode; applyMode(); save();
  });

  /* ---------- photo ---------- */
  $('photoFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; e.target.value = ''; $('acct').open = false;
    if (!f || !/^image\//.test(f.type)) return;
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () {
      var S = 240, c = document.createElement('canvas'); c.width = c.height = S;
      var m = Math.min(img.naturalWidth, img.naturalHeight);
      c.getContext('2d').drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, 0, 0, S, S);
      URL.revokeObjectURL(url);
      state.photo = c.toDataURL('image/jpeg', 0.85);
      commit(false);
      saveEl.textContent = 'Photo added – saving…';
    };
    img.onerror = function () { URL.revokeObjectURL(url); saveEl.textContent = 'That photo couldn\'t be read – try a JPG or PNG'; };
    img.src = url;
  });
  $('photoRemove').addEventListener('click', function () { delete state.photo; $('acct').open = false; commit(false); });

  /* Her own cheer-squad picture: kept whole (not cropped) and transparent where the file is. */
  $('mascotFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; e.target.value = ''; $('acct').open = false;
    if (!f || !/^image\//.test(f.type)) return;
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () {
      var S = 200, k = Math.min(1, S / Math.max(img.naturalWidth, img.naturalHeight));
      var w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      state.mascot = c.toDataURL('image/png');
      if (state.mascot.length > 400000) state.mascot = c.toDataURL('image/jpeg', 0.85);
      commit(false);
      saveEl.textContent = 'Picture added – saving…';
      $('hype').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    img.onerror = function () { URL.revokeObjectURL(url); saveEl.textContent = 'That picture couldn\'t be opened. Try a JPG or PNG (or a screenshot of it).'; };
    img.src = url;
  });
  $('mascotRemove').addEventListener('click', function () { delete state.mascot; $('acct').open = false; commit(false); });

  /* ---------- backup: download and restore ---------- */
  $('exportBtn').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'bambam-job-hunt-' + iso(TODAY) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    $('acct').open = false;
  });
  var pendingImport = null;
  $('importFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; e.target.value = ''; $('acct').open = false;
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var b = $('importBanner'); b.hidden = false;
      try { pendingImport = normalize(JSON.parse(rd.result)); }
      catch (_) { pendingImport = null; b.innerHTML = '<span class="grow">That file isn\'t a tracker backup. Choose a .json file downloaded from this app.</span><button type="button" class="small" data-imp="cancel">Close</button>'; return; }
      var p = pendingImport;
      b.innerHTML = '<span class="grow">Backup has ' + p.apps.length + ' role' + (p.apps.length === 1 ? '' : 's') + ', ' + p.wins.length + ' win' + (p.wins.length === 1 ? '' : 's') + ' and ' + p.stories.length + ' stor' + (p.stories.length === 1 ? 'y' : 'ies') + '. Add it to what\'s here, or replace everything?</span>' +
        '<button type="button" class="small primary" data-imp="merge">Add to my tracker</button><button type="button" class="small danger" data-imp="replace">Replace everything</button><button type="button" class="small" data-imp="cancel">Cancel</button>';
    };
    rd.readAsText(f);
  });
  $('importBanner').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    var act = t.dataset.imp, b = $('importBanner');
    if (act === 'merge' && pendingImport) {
      var ids = {};
      ['apps', 'wins', 'stories'].forEach(function (k) {
        ids = {}; state[k].forEach(function (x) { ids[x.id] = 1; });
        pendingImport[k].forEach(function (x) { if (!ids[x.id]) state[k].push(x); });
      });
      Object.keys(pendingImport.weeks).forEach(function (k) { if (!state.weeks[k]) state.weeks[k] = pendingImport.weeks[k]; });
      commit(false);
    } else if (act === 'replace' && pendingImport) {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Click again to replace'; return; }
      state = pendingImport; commit(false);
    }
    pendingImport = null; b.hidden = true; b.innerHTML = '';
  });

  /* ---------- auth ---------- */
  var authMode = 'signin'; // signin | signup | forgot
  function setAuthMode(m) {
    authMode = m;
    var msg = $('authMsg'); msg.textContent = ''; msg.className = 'msg';
    $('authPassWrap').hidden = m === 'forgot';
    $('authPass').required = m !== 'forgot';
    $('authPass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    $('authTitle').textContent = m === 'signup' ? 'Create your account' : m === 'forgot' ? 'Reset your password' : 'Welcome back';
    $('authLede').textContent = m === 'signup' ? 'Use an email you check. Passwords need at least 8 characters.' : m === 'forgot' ? 'We\'ll email you a link to choose a new password.' : 'Sign in to see your applications, prep and plan.';
    $('authSubmit').textContent = m === 'signup' ? 'Create account' : m === 'forgot' ? 'Send reset link' : 'Sign in';
    $('authToggle').textContent = m === 'signin' ? 'New here? Create an account' : 'Back to sign in';
    $('authForgot').hidden = m !== 'signin';
  }
  $('authToggle').addEventListener('click', function () { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); });
  $('authForgot').addEventListener('click', function () { setAuthMode('forgot'); });
  function friendly(err) {
    var m = (err && (err.message || err.error_description)) || 'Something went wrong. Try again.';
    if (/invalid login credentials/i.test(m)) return 'That email and password don\'t match. Check them, or reset your password.';
    if (/email not confirmed/i.test(m)) return 'Confirm your email first: open the link we sent, then sign in.';
    if (/already registered/i.test(m)) return 'There\'s already an account with that email. Sign in instead.';
    if (/signups not allowed|signup is disabled/i.test(m)) return 'New accounts are switched off for this app.';
    if (/rate limit/i.test(m)) return 'Too many emails sent in a short time. Wait a few minutes and try again.';
    if (/failed to fetch|network/i.test(m)) return 'Can\'t reach the server. Check your connection and try again.';
    return m;
  }
  var redirectTo = location.origin + location.pathname;
  $('authForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var email = $('authEmail').value.trim(), pass = $('authPass').value, msg = $('authMsg'), btn = $('authSubmit');
    msg.className = 'msg';
    if (!/^\S+@\S+\.\S+$/.test(email)) { msg.className = 'msg err'; msg.textContent = 'Enter a valid email address.'; return; }
    if (authMode !== 'forgot' && pass.length < 8) { msg.className = 'msg err'; msg.textContent = 'Passwords need at least 8 characters.'; return; }
    btn.disabled = true; msg.textContent = 'One moment…';
    var r;
    try {
      if (authMode === 'signin') r = await sb.auth.signInWithPassword({ email: email, password: pass });
      else if (authMode === 'signup') r = await sb.auth.signUp({ email: email, password: pass, options: { emailRedirectTo: redirectTo } });
      else r = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo });
    } catch (err) { r = { error: err }; }
    btn.disabled = false;
    if (r.error) { msg.className = 'msg err'; msg.textContent = friendly(r.error); return; }
    if (authMode === 'signup' && !(r.data && r.data.session)) { msg.className = 'msg ok'; msg.textContent = 'Account created. Check your email for a confirmation link, then come back and sign in.'; setTimeout(function () { setAuthMode('signin'); $('authMsg').className = 'msg ok'; $('authMsg').textContent = 'Confirm your email, then sign in here.'; }, 50); return; }
    if (authMode === 'forgot') { msg.className = 'msg ok'; msg.textContent = 'If that email has an account, a reset link is on its way.'; return; }
    msg.textContent = '';
  });
  $('resetForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var pass = $('resetPass').value, msg = $('resetMsg');
    if (pass.length < 8) { msg.className = 'msg err'; msg.textContent = 'Passwords need at least 8 characters.'; return; }
    var r = await sb.auth.updateUser({ password: pass });
    if (r.error) { msg.className = 'msg err'; msg.textContent = friendly(r.error); return; }
    msg.className = 'msg ok'; msg.textContent = 'Password saved.';
    recovering = false; history.replaceState(null, '', location.pathname); loadData();
  });
  $('signOutBtn').addEventListener('click', async function () {
    if (saveTimer) { clearTimeout(saveTimer); await persist(); }
    await sb.auth.signOut();
  });

  /* ---------- load ---------- */
  var recovering = false;
  var loadingNow = false;
  async function loadData() {
    loadingNow = true;
    show('loading');
    loadFailed = false; $('loadBanner').hidden = true;
    var r;
    try { r = await sb.from('tracker').select('data').eq('user_id', user.id).maybeSingle(); }
    catch (err) { r = { error: err }; }
    if (r.error) {
      loadFailed = true; state = blank();
      $('loadBanner').innerHTML = '<span class="grow">Couldn\'t load your tracker (' + esc(friendly(r.error)) + '). Nothing will be saved until it loads, so your data stays safe.</span><button type="button" class="small" id="retryLoad">Try again</button>';
      $('loadBanner').hidden = false;
      $('retryLoad').addEventListener('click', loadData);
    } else if (!r.data) {
      state = blank();
      await sb.from('tracker').insert({ user_id: user.id, data: state });
    } else {
      state = normalize(r.data.data);
    }
    $('acctEmail').textContent = 'Signed in as ' + (user.email || '');
    loadingNow = false;
    show('app'); route(); renderAll();
    loadLeads();
    saveEl.textContent = loadFailed ? 'Not connected' : 'Saved';
  }

  async function init() {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { show('setup'); return; }
    if (!window.supabase || !window.supabase.createClient) { show('setup'); $('screen-setup').querySelector('p').textContent = 'The sign-in service didn\'t load. Check your connection and refresh the page.'; return; }
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    setAuthMode('signin');
    sb.auth.onAuthStateChange(function (event, session) {
      // Defer: Supabase recommends not awaiting its own calls inside this callback.
      setTimeout(function () {
        if (event === 'PASSWORD_RECOVERY') { recovering = true; user = session && session.user; show('reset'); return; }
        if (recovering) return;
        if (session && session.user) {
          var changed = !user || user.id !== session.user.id;
          user = session.user;
          if ((changed || $('screen-app').hidden) && !loadingNow) loadData();
        } else {
          user = null; state = blank(); show('auth');
        }
      }, 0);
    });
  }
  init();
})();
