(() => {
  let schedule = [];
  const $ = (selector) => document.querySelector(selector);
  const pad = (n) => String(n).padStart(2, "0");

  function normalizeDate(value) {
    const m = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
  }
  function normalizeTime(value) {
    const m = String(value || "").trim().match(/(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?/);
    return m ? `${pad(m[1])}:${m[2]}` : "";
  }
  function formatDate(value) {
    const d = normalizeDate(value);
    if (!d) return "Fecha no disponible";
    const [y,m,day] = d.split("-");
    return `${day}-${m}-${y}`;
  }
  function shiftLabel(value) {
    const v = String(value || "").toUpperCase();
    return v === "MORNING" ? "Mañana" : v === "AFTERNOON" ? "Tarde" : "Turno único";
  }
  function toDateTime(date, time) {
    const [y,m,d] = date.split("-").map(Number);
    const [h,min] = time.split(":").map(Number);
    return new Date(y,m-1,d,h,min,0,0);
  }
  function isWindowOpen(item) {
    const start = toDateTime(item.date, item.startTime);
    const end = toDateTime(item.date, item.endTime);
    const before = Number(window.SAYURI_CONFIG.ATTENDANCE_BEFORE_MINUTES || 120);
    const after = Number(window.SAYURI_CONFIG.ATTENDANCE_AFTER_MINUTES || 120);
    const now = Date.now();
    return now >= start.getTime()-before*60000 && now <= end.getTime()+after*60000;
  }
  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }
  function renderProfile(worker) {
    const user = SayuriAPI.getSession()?.user || {};
    const name = [worker?.name,worker?.lastName].filter(Boolean).join(" ") || user.username || "—";
    document.querySelectorAll("[data-user-name]").forEach(el => el.textContent = name);
    $("#profile-data").innerHTML = `
      <div><dt>Nombre</dt><dd>${esc(name)}</dd></div>
      <div><dt>Usuario</dt><dd>${esc(user.username || "—")}</dd></div>
      <div><dt>RUT</dt><dd>${esc(worker?.rut || "—")}</dd></div>
      <div><dt>Teléfono</dt><dd>${esc(worker?.phone || "—")}</dd></div>
      <div><dt>Correo</dt><dd>${esc(worker?.email || "—")}</dd></div>`;
  }
  function renderSummary(summary = {}) {
    $("#signed-total").textContent = Number(summary.totalSigned || 0);
    const list = $("#signed-by-function");
    const rows = Object.entries(summary.byFunction || {});
    list.innerHTML = rows.length ? rows.map(([fn,count]) =>
      `<div class="worker-stat-row"><span>${esc(fn)}</span><strong>${count}</strong></div>`).join("") :
      '<p class="muted">Aún no tienes eventos firmados.</p>';
  }
  const money = (value) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(value || 0));
  function renderEventValues(result = {}) {
    const box = $("#worker-event-values");
    const events = result.events || [];
    if (!events.length) {
      box.innerHTML = '<p class="muted">Todavía no tienes eventos con asistencia válida.</p><div class="worker-earnings-total"><span>Total</span><strong>$0</strong></div>';
      return;
    }
    box.innerHTML = `<div class="worker-event-value-list">${events.map((event, index) => `<div class="worker-event-value"><span>Evento ${index + 1}</span><strong>${money(event.value)}</strong></div>`).join("")}</div><div class="worker-earnings-total"><span>Total</span><strong>${money(result.totalEarnings)}</strong></div>`;
  }
  function renderMissed(missed = []) {
    const box = $("#missed-alerts");
    box.innerHTML = "";
    if (!missed.length) {
      box.innerHTML = '<div class="worker-ok">No tienes turnos pendientes de firma.</div>';
      return;
    }
    box.innerHTML = missed.map(item => `
      <article class="missed-item">
        <strong>Firma no registrada · ${esc(formatDate(item.date))}</strong>
        <span>${esc(shiftLabel(item.shiftType))} · ${esc(item.startTime)}–${esc(item.endTime)} · ${esc(item.cargo)}</span>
        <small>${item.status === "REJECTED" ? "Asistencia rechazada por administración" : "El período de firma terminó sin registro."}</small>
      </article>`).join("");
  }
  function renderSchedule() {
    $("#schedule-count").textContent = schedule.length;
    const box = $("#worker-schedule");
    box.innerHTML = "";
    if (!schedule.length) {
      box.innerHTML = '<div class="empty-state">No tienes turnos asignados.</div>';
      return;
    }
    schedule.forEach(item => {
      const card = document.createElement("article");
      card.className = "schedule-item";
      const signed = item.attendanceSigned;
      const canSign = !signed && isWindowOpen(item) && item.attendanceStatus !== "REJECTED";
      let state = signed ? (item.attendanceStatus === "ADMIN_VALIDATED" ? "Validada por administración" : "Firmada") :
        item.attendanceStatus === "REJECTED" ? "Rechazada" :
        isWindowOpen(item) ? "Firma disponible" : "Programado";
      card.innerHTML = `
        <div class="schedule-date"><strong>${esc(formatDate(item.date))}</strong><small>${esc(shiftLabel(item.shiftType))}</small></div>
        <div class="schedule-details"><h3>${esc(item.cargo || "Función no definida")}</h3><p>${esc(item.startTime)}–${esc(item.endTime)}</p></div>
        <div class="schedule-sign-action">
          <span class="schedule-status ${signed ? "signed" : ""}">${esc(state)}</span>
          ${canSign ? `<button class="sign-button sign-individual" type="button" data-assignment="${esc(item.assignmentId)}">Firmar este turno</button>` : ""}
        </div>`;
      box.appendChild(card);
    });
    box.querySelectorAll("[data-assignment]").forEach(btn => {
      btn.addEventListener("click", () => signAssignment(btn.dataset.assignment, btn));
    });
  }
  async function load() {
    try {
      const [result, earnings] = await Promise.all([SayuriAPI.workerSchedule(), SayuriAPI.workerEarnings()]);
      renderEventValues(earnings);
      schedule = (result.schedule || []).map(item => ({
        ...item, date: normalizeDate(item.date), startTime: normalizeTime(item.startTime),
        endTime: normalizeTime(item.endTime), attendanceSigned: Boolean(item.attendanceSigned)
      }));
      renderProfile(result.worker || {});
      renderSummary(result.attendanceSummary || {});
      renderMissed(result.missed || []);
      renderSchedule();
    } catch (error) {
      $("#worker-schedule").innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
      const earningsBox = $("#worker-event-values");
      if (earningsBox) earningsBox.innerHTML = `<p class="muted">${esc(error.message)}</p>`;
    }
  }
  async function signAssignment(assignmentId, button) {
    button.disabled = true;
    button.textContent = "Registrando…";
    try {
      await SayuriAPI.signAttendance(assignmentId);
      await load(); // refresca estadísticas, avisos y botón: la firma desaparece de pendientes
    } catch (error) {
      button.disabled = false;
      button.textContent = "Reintentar firma";
      alert(error.message);
    }
  }
  function tick() {
    $("#clock").textContent = new Date().toLocaleTimeString("es-CL",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  }
  document.addEventListener("DOMContentLoaded", () => {
    load(); tick(); setInterval(tick,1000);
    setInterval(load,60000);
  });
})();