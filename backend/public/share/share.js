// Live trip page for a trusted contact. Polls every 3 s (NFR-P4).
(() => {
  const token = location.pathname.split('/').pop();
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const panel = document.getElementById('panel');
  const map = L.map('map', { zoomControl: true }).setView([31.52, 74.35], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);

  let routeLayer, carMarker, destMarker, fitted = false, timer;

  async function refresh() {
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) {
        clearInterval(timer);
        document.getElementById('map').style.display = 'none';
        panel.innerHTML = `<div class="ended"><div class="title">${res.status === 410 ? 'Trip ended' : 'Link not found'}</div><p class="muted">This live-tracking link is no longer active.</p></div>`;
        return;
      }
      render(data);
    } catch {
      /* keep last state; retry next tick */
    }
  }

  function render(d) {
    const latlngs = d.route.map(([lng, lat]) => [lat, lng]);
    if (!routeLayer) routeLayer = L.polyline(latlngs, { color: '#1f6feb', weight: 5, opacity: 0.7 }).addTo(map);
    if (!destMarker) destMarker = L.marker([d.destinationLocation[1], d.destinationLocation[0]]).addTo(map).bindPopup('Destination');
    if (d.location) {
      const ll = [d.location[1], d.location[0]];
      if (!carMarker) carMarker = L.circleMarker(ll, { radius: 10, color: '#fff', weight: 3, fillColor: d.offRoute ? '#cf222e' : '#1a7f37', fillOpacity: 1 }).addTo(map);
      else carMarker.setLatLng(ll).setStyle({ fillColor: d.offRoute ? '#cf222e' : '#1a7f37' });
    }
    if (!fitted) {
      map.fitBounds(routeLayer.getBounds(), { padding: [30, 30] });
      fitted = true;
    }
    const statusText = { open: 'Not started yet', in_progress: 'On the way', completed: 'Arrived' }[d.status] || d.status;
    const updated = d.locationAt ? `Location updated ${Math.max(0, Math.round((Date.now() - new Date(d.locationAt)) / 1000))} s ago` : 'Waiting for the first location update';
    const v = d.vehicle || {};
    panel.innerHTML = `
      ${d.offRoute ? '<div class="alert">The car is off the planned route</div>' : ''}
      <div><span class="status">${esc(statusText)}</span></div>
      <div class="title">${esc(d.origin.split(',')[0])} → ${esc(d.destination.split(',')[0])}</div>
      <div>Driver: <b>${esc(d.driver.name)}</b> ${d.driver.rating ? `★ ${d.driver.rating}` : ''}</div>
      <div>${esc([v.color, v.make, v.model].filter(Boolean).join(' '))} <span class="plate">${esc(v.plate || '')}</span></div>
      <div>ETA: <b>${new Date(d.eta).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b></div>
      <div class="muted">${updated}</div>`;
  }

  refresh();
  timer = setInterval(refresh, 3000);
})();
