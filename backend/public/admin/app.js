/* UniRide admin console — plain JS, talks to /api/admin (requires admin + 2FA session). */
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (d) => (d ? new Date(d).toLocaleString() : '');
  const mapLink = (c) => (c ? `<a target="_blank" rel="noopener" href="https://maps.google.com/?q=${c[1]},${c[0]}">${c[1].toFixed(5)}, ${c[0].toFixed(5)}</a>` : '—');

  let token = sessionStorage.getItem('uniride_admin_token');
  let tempToken = null;
  let socket = null;

  async function api(path, opts = {}) {
    const res = await fetch(`/api${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...opts.headers },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) {
      logout();
      throw new Error('Session expired');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // ---------- auth ----------
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#loginError').textContent = '';
    const f = new FormData(e.target);
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email: f.get('email'), password: f.get('password'), admin: true } });
      tempToken = data.tempToken;
      $('#loginForm').classList.add('hidden');
      $('#otpForm').classList.remove('hidden');
      if (data.devCode) $('#otpHint').textContent = `Development mode: your code is ${data.devCode}`;
    } catch (err) {
      $('#loginError').textContent = err.message;
    }
  });

  $('#otpForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#otpError').textContent = '';
    try {
      const data = await api('/auth/admin/verify-2fa', { method: 'POST', body: { tempToken, code: new FormData(e.target).get('code') } });
      token = data.accessToken;
      sessionStorage.setItem('uniride_admin_token', token);
      sessionStorage.setItem('uniride_admin_name', data.user.name);
      sessionStorage.setItem('uniride_super', data.user.isSuperAdmin ? '1' : '');
      start();
    } catch (err) {
      $('#otpError').textContent = err.message;
    }
  });

  function logout() {
    token = null;
    sessionStorage.clear();
    socket?.disconnect();
    $('#console').classList.add('hidden');
    $('#login').classList.remove('hidden');
    $('#loginForm').classList.remove('hidden');
    $('#otpForm').classList.add('hidden');
  }
  $('#logout').addEventListener('click', logout);

  // ---------- tabs ----------
  let current = 'dashboard';
  const loaders = {
    dashboard: loadStats,
    drivers: loadDrivers,
    reports: loadReports,
    sos: loadSos,
    users: () => loadUsers(''),
    rides: loadRides,
    audit: loadAudit,
  };
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      current = b.dataset.tab;
      document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== current));
      loaders[current]().catch(alertErr);
    })
  );
  const alertErr = (e) => alert(e.message);
  const reload = () => Promise.all([loaders[current](), current !== 'dashboard' && loadStats()]).catch(alertErr);

  // ---------- dashboard ----------
  async function loadStats() {
    const s = await api('/admin/stats');
    const cards = [
      ['Registered users', s.users],
      ['Approved drivers', s.drivers],
      ['Pending drivers', s.pendingDrivers],
      ['Open reports', s.openReports],
      ['Active SOS', s.activeSos],
      ['Upcoming open rides', s.openOffers],
      ['Trips today', s.tripsToday],
      ['Completed rider trips', s.completedTrips],
    ];
    $('#stats').innerHTML = cards.map(([l, v]) => `<div class="stat"><span class="muted">${l}</span><b>${v}</b></div>`).join('');
    $('#badgeDrivers').textContent = s.pendingDrivers || '';
    $('#badgeReports').textContent = s.openReports || '';
    $('#badgeSos').textContent = s.activeSos || '';
  }

  // ---------- drivers ----------
  async function showDoc(userId, type) {
    const res = await fetch(`/api/admin/users/${userId}/documents/${type}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return alert('Document not available');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const isPdf = blob.type === 'application/pdf';
    $('#docImg').classList.toggle('hidden', isPdf);
    $('#docPdf').classList.toggle('hidden', !isPdf);
    if (isPdf) $('#docPdf').src = url;
    else $('#docImg').src = url;
    $('#docDialog').showModal();
  }

  async function loadDrivers() {
    const { drivers } = await api('/admin/drivers/pending');
    $('#driversList').innerHTML = drivers.length
      ? drivers
          .map((u) => {
            const v = u.driver?.vehicle || {};
            return `<div class="item">
              <div class="row"><strong>${esc(u.name)}</strong><span class="muted">${esc(u.email)} · ${esc(u.phone)}</span>
                ${u.emailVerified && u.phoneVerified ? '<span class="tag green">verified</span>' : '<span class="tag amber">unverified</span>'}</div>
              <div>Licence: <b>${esc(u.driver?.licenceNumber)}</b> · Vehicle: <b>${esc(v.color)} ${esc(v.make)} ${esc(v.model)}</b> · Plate <b>${esc(v.plate)}</b> · ${esc(v.seats)} seats</div>
              <div>Department: ${esc(u.department || '—')} · Student ID: ${esc(u.studentId || '—')}</div>
              <div class="row">
                ${u.driver?.hasLicenceDoc ? `<button class="ghost" data-doc="${u.id}" data-type="licence">View licence</button>` : '<span class="tag red">no licence file</span>'}
                ${u.hasStudentIdDoc ? `<button class="ghost" data-doc="${u.id}" data-type="student-id">View student ID</button>` : ''}
                ${v.photoUrl ? `<a target="_blank" href="${esc(v.photoUrl)}">Vehicle photo</a>` : ''}
              </div>
              <div class="row">
                <button class="green" data-decide="approve" data-id="${u.id}">Approve</button>
                <button class="amber" data-decide="resubmit" data-id="${u.id}">Request resubmission</button>
                <button class="red" data-decide="reject" data-id="${u.id}">Reject</button>
              </div>
            </div>`;
          })
          .join('')
      : '<p class="muted">No pending applications.</p>';
  }
  $('#driversList').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.doc) return showDoc(b.dataset.doc, b.dataset.type);
    if (b.dataset.decide) {
      let reason;
      if (b.dataset.decide !== 'approve') {
        reason = prompt(b.dataset.decide === 'resubmit' ? 'What needs to be resubmitted? (e.g. licence photo unreadable)' : 'Reason for rejection');
        if (!reason) return;
      }
      await api(`/admin/drivers/${b.dataset.id}/decision`, { method: 'POST', body: { decision: b.dataset.decide, reason } }).catch(alertErr);
      reload();
    }
  });

  // ---------- reports ----------
  async function loadReports() {
    const { reports } = await api(`/admin/reports?status=${$('#reportStatus').value}`);
    $('#reportsList').innerHTML = reports.length
      ? reports
          .map(
            (r) => `<div class="item">
          <div class="row"><span class="tag ${r.category === 'harassment' || r.category === 'unsafe_driving' ? 'red' : ''}">${esc(r.category.replace('_', ' '))}</span>
            <span class="muted">${fmt(r.createdAt)}</span><span class="tag">${esc(r.status)}</span></div>
          <div><b>${esc(r.reporter?.name)}</b> reported <b>${esc(r.reported?.name)}</b> (${esc(r.reported?.email)}) —
            rating ${r.reported?.ratingAvg?.toFixed?.(1) ?? '—'}, ${r.reported?.warnings ?? 0} warnings, ${r.reportsAgainstUser} report(s) total, status ${esc(r.reported?.status)}</div>
          <div>${esc(r.details || 'No details')}</div>
          ${r.offer ? `<div class="muted">Ride: ${esc(r.offer)}</div>` : ''}
          ${r.status === 'open'
            ? `<div class="row">
              <button class="amber" data-act="warn" data-id="${r._id}">Warn</button>
              <button class="red" data-act="suspend" data-id="${r._id}">Suspend</button>
              <button class="red" data-act="ban" data-id="${r._id}">Ban</button>
              <button class="ghost" data-act="dismiss" data-id="${r._id}">Dismiss</button></div>`
            : `<div class="muted">Action: ${esc(r.action)} by ${esc(r.handledBy?.name)} — ${esc(r.adminNote || '')}</div>`}
        </div>`
          )
          .join('')
      : '<p class="muted">No reports.</p>';
  }
  $('#reportStatus').addEventListener('change', () => loadReports().catch(alertErr));
  $('#reportsList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const note = prompt('Note for the record (shown to the user for warnings/suspensions):') ?? undefined;
    if (note === undefined) return;
    let days;
    if (b.dataset.act === 'suspend') days = Number(prompt('Suspend for how many days?', '7')) || 7;
    if (b.dataset.act === 'ban' && !confirm('Ban this user permanently?')) return;
    await api(`/admin/reports/${b.dataset.id}/action`, { method: 'POST', body: { action: b.dataset.act, note, days } }).catch(alertErr);
    reload();
  });

  // ---------- SOS ----------
  async function loadSos() {
    const { incidents } = await api(`/admin/sos?status=${$('#sosStatus').value}`);
    $('#sosList').innerHTML = incidents.length
      ? incidents
          .map((i) => {
            const v = i.offer?.driver?.driver?.vehicle;
            return `<div class="item ${i.status === 'active' ? 'sos' : ''}">
            <div class="row"><strong>🚨 ${esc(i.user?.name)}</strong><span class="tag ${i.status === 'active' ? 'red' : 'green'}">${esc(i.status)}</span><span class="muted">${fmt(i.createdAt)}</span></div>
            <div>Phone: <b>${esc(i.user?.phone)}</b> · Email: ${esc(i.user?.email)}</div>
            <div>Last location: ${mapLink(i.lastLocation)}</div>
            ${i.offer ? `<div>Trip: ${esc(i.offer.origin?.address)} → ${esc(i.offer.destination?.address)} · Driver ${esc(i.offer.driver?.name)} ${v ? `(${esc(v.color)} ${esc(v.make)} ${esc(v.model)}, ${esc(v.plate)})` : ''}</div>` : '<div class="muted">No trip attached</div>'}
            <div>Emergency contacts notified: ${i.notifiedContacts ?? 0} — ${(i.user?.emergencyContacts || []).map((c) => `${esc(c.name)} ${esc(c.phone)}`).join(', ') || 'none'}</div>
            ${i.status === 'active' ? `<div class="row"><button class="green" data-resolve="${i._id}">Mark resolved</button></div>` : `<div class="muted">${esc(i.note || '')}</div>`}
          </div>`;
          })
          .join('')
      : '<p class="muted">No incidents.</p>';
  }
  $('#sosStatus').addEventListener('change', () => loadSos().catch(alertErr));
  $('#sosList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-resolve]');
    if (!b) return;
    const note = prompt('Resolution note (what happened / who was contacted):');
    if (note === null) return;
    await api(`/admin/sos/${b.dataset.resolve}/resolve`, { method: 'POST', body: { note } }).catch(alertErr);
    reload();
  });

  // ---------- users ----------
  async function loadUsers(q) {
    const { users } = await api(`/admin/users?q=${encodeURIComponent(q)}`);
    const isSuper = !!sessionStorage.getItem('uniride_super');
    $('#usersBody').innerHTML = users
      .map(
        (u) => `<tr>
        <td>${esc(u.name)}${u.isSuperAdmin ? ' <span class="tag amber">super admin</span>' : u.isAdmin ? ' <span class="tag">admin</span>' : ''}${u.studentId ? `<br><small>${esc(u.studentId)}</small>` : ''}</td><td>${esc(u.email)}</td>
        <td>${u.driverStatus === 'approved' ? 'Driver + rider' : 'Rider'}${u.driverStatus === 'pending' ? ' <span class="tag amber">driver pending</span>' : ''}</td>
        <td>${u.ratingCount ? `${u.ratingAvg} (${u.ratingCount})` : '—'}</td>
        <td><span class="tag ${u.status === 'active' ? 'green' : 'red'}">${esc(u.status)}</span>${u.suspendedUntil && u.status === 'suspended' ? `<br><small>until ${fmt(u.suspendedUntil)}</small>` : ''}${u.warnings ? `<br><small>${u.warnings} warning(s)</small>` : ''}</td>
        <td>${u.lateCancellations30d}</td>
        <td class="row" style="margin:0">${
          u.isSuperAdmin || (u.isAdmin && !isSuper)
            ? '<span class="muted">protected</span>'
            : `<button class="amber" data-uact="warn" data-id="${u.id}">Warn</button>
          ${u.status === 'active' ? `<button class="red" data-uact="suspend" data-id="${u.id}">Suspend</button>` : `<button class="green" data-uact="reactivate" data-id="${u.id}">Reactivate</button>`}
          ${u.status !== 'banned' ? `<button class="red" data-uact="ban" data-id="${u.id}">Ban</button>` : ''}`
        }${isSuper && !u.isSuperAdmin ? `<button class="ghost" data-role="${u.isAdmin ? 'remove' : 'grant'}" data-id="${u.id}">${u.isAdmin ? 'Remove admin' : 'Make admin'}</button>` : ''}
        </td></tr>`
      )
      .join('');
  }
  $('#userSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    loadUsers(new FormData(e.target).get('q')).catch(alertErr);
  });
  $('#usersBody').addEventListener('click', async (e) => {
    const r = e.target.closest('button[data-role]');
    if (r) {
      const grant = r.dataset.role === 'grant';
      if (!confirm(grant ? 'Give this user admin access to the console?' : 'Remove admin access from this user?')) return;
      await api(`/admin/users/${r.dataset.id}/role`, { method: 'POST', body: { admin: grant } }).catch(alertErr);
      return loadUsers(new FormData($('#userSearch')).get('q')).catch(alertErr);
    }
    const b = e.target.closest('button[data-uact]');
    if (!b) return;
    const action = b.dataset.uact;
    const reason = prompt(`Reason for ${action}:`);
    if (reason === null) return;
    const days = action === 'suspend' ? Number(prompt('Days?', '7')) || 7 : undefined;
    await api(`/admin/users/${b.dataset.id}/action`, { method: 'POST', body: { action, reason, days } }).catch(alertErr);
    loadUsers(new FormData($('#userSearch')).get('q')).catch(alertErr);
  });

  // ---------- rides ----------
  async function loadRides() {
    const s = $('#rideStatus').value;
    const { offers } = await api(`/admin/offers${s ? `?status=${s}` : ''}`);
    $('#ridesBody').innerHTML = offers
      .map(
        (o) =>
          `<tr><td>${fmt(o.departureTime)}</td><td>${esc(o.driver?.name)}</td><td>${esc(o.origin.address)}</td><td>${esc(o.destination.address)}</td><td>${o.seatsTotal - o.seatsAvailable}/${o.seatsTotal}</td><td>${o.distanceKm}</td><td><span class="tag">${esc(o.status)}</span></td></tr>`
      )
      .join('');
  }
  $('#rideStatus').addEventListener('change', () => loadRides().catch(alertErr));

  // ---------- audit ----------
  async function loadAudit() {
    const f = $('#auditFilter').value.trim();
    const { logs } = await api(`/admin/audit${f ? `?action=${encodeURIComponent(f)}` : ''}`);
    $('#auditBody').innerHTML = logs
      .map((l) => `<tr><td>${fmt(l.createdAt)}</td><td>${esc(l.action)}</td><td>${esc(l.actor?.name || 'system')}</td><td>${esc(l.targetType || '')} ${esc(l.target || '')}</td><td><pre>${esc(l.meta ? JSON.stringify(l.meta) : '')}</pre></td></tr>`)
      .join('');
  }
  let auditTimer;
  $('#auditFilter').addEventListener('input', () => {
    clearTimeout(auditTimer);
    auditTimer = setTimeout(() => loadAudit().catch(alertErr), 300);
  });

  // ---------- realtime ----------
  function connectSocket() {
    socket = io({ auth: { token } });
    socket.on('sos:new', (p) => {
      $('#sosBanner').textContent = `🚨 SOS from ${p.user.name} (${p.user.phone || ''}) at ${new Date(p.at).toLocaleTimeString()} — click to open`;
      $('#sosBanner').classList.remove('hidden');
      try {
        new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=').play();
      } catch {}
      reload();
    });
    socket.on('sos:update', reload);
    socket.on('report:new', reload);
    socket.on('driver:pending', reload);
  }
  $('#sosBanner').addEventListener('click', () => {
    $('#sosBanner').classList.add('hidden');
    document.querySelector('#tabs button[data-tab="sos"]').click();
  });

  function start() {
    $('#login').classList.add('hidden');
    $('#console').classList.remove('hidden');
    $('#me').textContent = sessionStorage.getItem('uniride_admin_name') || '';
    $('#superTag').classList.toggle('hidden', !sessionStorage.getItem('uniride_super'));
    loadStats().catch(alertErr);
    connectSocket();
  }

  if (token) start();
  else $('#login').classList.remove('hidden');
})();
