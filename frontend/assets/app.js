const API_BASE = window.__PORTAIL_API__ || 'http://localhost:8000';

const state = {
  token: localStorage.getItem('token') || null,
  user: null,
  courses: [],
  sessions: [],
  activeSessionId: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function toast(el, msg, kind = 'ok'){
  if(!el) return;
  el.textContent = msg;
  el.classList.remove('ok','err');
  el.classList.add(kind);
  el.style.display = 'block';
  setTimeout(()=>{ el.style.display='none'; }, 4500);
}

async function apiFetch(path, options = {}){
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');

  const token = state.token || localStorage.getItem('token');
  if(token){ headers.set('Authorization', `Bearer ${token}`); }

  let body = options.body;
  if(body && typeof body === 'object' && !(body instanceof FormData)){
    headers.set('Content-Type','application/json');
    body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers, body });
  const text = await res.text();
  const data = text ? (()=>{ try{ return JSON.parse(text);}catch{ return text; } })() : null;

  if(!res.ok){
    const detail = data && data.detail ? data.detail : (data || res.statusText);
    const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    err.status = res.status;
    throw err;
  }
  return data;
}

function setToken(token){
  state.token = token;
  if(token) localStorage.setItem('token', token);
  else localStorage.removeItem('token');
}

function showPage(page){
  $$('.page').forEach(p => {
    const name = p.getAttribute('data-page');
    p.hidden = name !== page;
  });

  $$('.navlink[data-route]').forEach(btn => {
    const r = btn.getAttribute('data-route');
    btn.classList.toggle('active', r === page);
  });
}

function requireAuth(){
  if(!state.token){
    showPage('auth');
    return false;
  }
  return true;
}

async function loadMe(){
  state.user = await apiFetch('/users/me');
  return state.user;
}

function renderProfile(){
  const root = $('#profileKv');
  if(!root || !state.user) return;
  const u = state.user;
  root.innerHTML = '';
  const rows = [
    ['id', u.id],
    ['email', u.email],
    ['username', u.username],
    ['full_name', u.full_name],
    ['role', u.role],
    ['is_active', u.is_active],
    ['created_at', u.created_at],
  ];
  for(const [k,v] of rows){
    const r = document.createElement('div');
    r.className = 'kv-row';
    r.innerHTML = `<div class="k">${k}</div><div class="v">${String(v)}</div>`;
    root.appendChild(r);
  }

  $('#pfFullName').value = u.full_name || '';
  $('#pfEmail').value = u.email || '';
}

async function loadCourses(){
  $('#coursesSkeleton').hidden = false;
  const courses = await apiFetch('/courses');
  state.courses = courses;
  $('#coursesSkeleton').hidden = true;
  $('#coursesList').innerHTML = '';
  $('#coursesCount').textContent = `Total: ${courses.length}`;

  if(courses.length === 0){
    $('#coursesList').innerHTML = `<div class="muted">Aucun cours accessible.</div>`;
    return;
  }

  for(const c of courses){
    const el = document.createElement('div');
    el.className = 'item';
    el.innerHTML = `
      <div class="item-title">${escapeHtml(c.title)}</div>
      <div class="item-sub">Code: <b>${escapeHtml(c.code)}</b> · Actif: ${c.is_active ? 'oui':'non'} · Teacher ID: ${c.teacher_id}</div>
    `;

    if(isStudent()){
      // Student can enroll if not already enrolled; but backend doesn't give enrollment flag in /courses.
      // We keep UI simple: add enroll button; backend will reject if already enrolled.
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.style.marginTop = '10px';
      btn.textContent = 'S’inscrire';
      btn.addEventListener('click', async (e)=>{
        e.stopPropagation();
        await enrollCourse(c.id);
      });
      el.appendChild(btn);
    }else{
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.style.marginTop = '10px';
      btn.textContent = 'Voir en chat';
      btn.addEventListener('click', ()=>{
        $('#chatCourseSelect').value = String(c.id);
        goto('chat');
      });
      el.appendChild(btn);
    }

    $('#coursesList').appendChild(el);
  }
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'<','>':'>','"':'"',"'":'&#039;'}[m]));
}


function isStudent(){ return state.user && String(state.user.role).toLowerCase().includes('student'); }

async function enrollCourse(courseId){
  const resToast = $('[data-toast]');
  try{
    await apiFetch('/enrollments/', { method:'POST', body:{ course_id: courseId } });
    toast(resToast, 'Inscription réussie !', 'ok');
    await loadCourses();
    await loadSessions();
  }catch(err){
    toast(resToast, err.message, 'err');
  }
}

async function logout(){
  setToken(null);
  state.user = null;
  state.courses = [];
  state.sessions = [];
  state.activeSessionId = null;
  $('#navLogout').style.display='none';
  showPage('auth');
}

function goto(page){
  if(!requireAuth() && page !== 'auth') return;
  showPage(page);
  if(page === 'dashboard') loadCourses().catch(console.error);
  if(page === 'chat') loadSessions().catch(console.error);
  if(page === 'calendar') loadCalendar().catch(console.error);
  if(page === 'profile') renderProfile();
}

async function loadSessions(){
  const sel = $('#chatCourseSelect');
  if(sel && state.courses.length === 0){
    await loadCourses();
  }

  if(sel){
    sel.innerHTML = '';
    for(const c of state.courses){
      const opt = document.createElement('option');
      opt.value = String(c.id);
      opt.textContent = `${c.title}`;
      sel.appendChild(opt);
    }
  }

  $('#sessionsList').innerHTML = '';
  $('#chatMessages').innerHTML = '';
  $('#chatTitle').textContent = 'Sélectionne une session';
  $('#chatMeta').textContent = '';
  $('#btnDeleteSession').disabled = true;
  $('#chatSkeleton').hidden = true;

  const sessions = await apiFetch('/chat/sessions');
  state.sessions = sessions;

  if(sessions.length === 0){
    $('#sessionsList').innerHTML = `<div class="muted">Aucune session. Crée-en une.</div>`;
    state.activeSessionId = null;
    return;
  }

  for(const s of sessions){
    const el = document.createElement('div');
    el.className = 'item';
    el.innerHTML = `<div class="item-title">${escapeHtml(s.title)}</div><div class="item-sub">Session ID: <b>${s.id}</b></div>`;
    el.addEventListener('click', ()=> selectSession(s.id));
    $('#sessionsList').appendChild(el);
  }

  selectSession(sessions[0].id);
}

async function selectSession(sessionId){
  state.activeSessionId = sessionId;
  $$('.item').forEach(x=> x.classList.remove('active'));
  // mark active
  const idx = state.sessions.findIndex(x=> x.id === sessionId);
  if(idx >= 0){
    const listItems = $('#sessionsList').children;
    if(listItems[idx]) listItems[idx].classList.add('active');
  }

  $('#btnDeleteSession').disabled = false;
  const history = await apiFetch(`/chat/sessions/${sessionId}`);
  renderMessages(history.messages);
  $('#chatTitle').textContent = history.session.title;
  $('#chatMeta').textContent = `Cours ID: ${history.session.course_id} · Créée: ${new Date(history.session.created_at).toLocaleString('fr-FR')}`;
}

function renderMessages(messages){
  const root = $('#chatMessages');
  root.innerHTML = '';
  for(const m of messages){
    const b = document.createElement('div');
    b.className = `bubble ${m.role === 'user' ? 'user':'assistant'}`;
    b.innerHTML = `<div class="content">${escapeHtml(m.content).replace(/\n/g,'<br/>')}</div>` +
                   (m.sources && m.sources.length ? `<div class="sources">Sources: ${escapeHtml(m.sources)}</div>` : '');
    root.appendChild(b);
  }
  root.scrollTop = root.scrollHeight;
}

async function createSession(){
  const courseId = $('#chatCourseSelect').value;
  if(!courseId) return;
  const title = `Session ${new Date().toLocaleString('fr-FR')}`;
  const created = await apiFetch('/chat/sessions', { method:'POST', body:{ course_id: Number(courseId), title } });
  await loadSessions();
  await selectSession(created.id);
}

async function sendMessage(message){
  if(!state.activeSessionId) throw new Error('Aucune session active');
  $('#chatSkeleton').hidden = false;

  try{
    const payload = { session_id: state.activeSessionId, message };
    const resp = await apiFetch('/ai/chat', { method:'POST', body: payload });

    // Add user bubble
    const root = $('#chatMessages');
    const userBubble = document.createElement('div');
    userBubble.className = 'bubble user';
    userBubble.innerHTML = `<div class="content">${escapeHtml(message).replace(/\n/g,'<br/>')}</div>`;
    root.appendChild(userBubble);

    // Add assistant bubble
    const assistantBubble = document.createElement('div');
    assistantBubble.className = 'bubble assistant';
    const sources = (resp.sources && resp.sources.length) ? ` <div class="sources">Sources: ${escapeHtml(JSON.stringify(resp.sources))}</div>` : '';
    assistantBubble.innerHTML = `<div class="content">${escapeHtml(resp.message).replace(/\n/g,'<br/>')}</div>${sources}`;
    root.appendChild(assistantBubble);

    root.scrollTop = root.scrollHeight;
  }finally{
    $('#chatSkeleton').hidden = true;
  }
}

async function deleteSession(){
  if(!state.activeSessionId) return;
  if(!confirm('Supprimer cette session ?')) return;
  await apiFetch(`/chat/sessions/${state.activeSessionId}`, { method:'DELETE' });
  state.activeSessionId = null;
  await loadSessions();
}

function toLocalInputValue(dt){
  // dt is ISO string
  const d = new Date(dt);
  const pad = (n)=> String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toISOFromLocalInput(value){
  if(!value) return null;
  const d = new Date(value);
  return d.toISOString();
}

async function loadCalendar(){
  const list = $('#calendarList');
  list.innerHTML = '';
  const events = await apiFetch('/calendar/');

  if(events.length === 0){
    list.innerHTML = `<div class="muted">Aucun événement.</div>`;
    return;
  }

  for(const ev of events){
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = `
      <div class="item-title">${escapeHtml(ev.title)}</div>
      <div class="item-sub">Type: ${escapeHtml(ev.event_type)} · Début: ${new Date(ev.start_datetime).toLocaleString('fr-FR')}</div>
      <div class="item-sub">Fin: ${ev.end_datetime ? new Date(ev.end_datetime).toLocaleString('fr-FR') : '—'} · Cours: ${ev.course_id ?? '—'}</div>
    `;
    item.addEventListener('click', ()=> editEvent(ev));
    list.appendChild(item);
  }
}

function editEvent(ev){
  $('#eventId').value = ev.id;
  $('#eventTitle').value = ev.title || '';
  $('#eventType').value = ev.event_type || 'lecture';
  $('#eventStart').value = toLocalInputValue(ev.start_datetime);
  $('#eventEnd').value = ev.end_datetime ? toLocalInputValue(ev.end_datetime) : '';
  $('#eventCourseId').value = ev.course_id ?? '';
  $('#eventDescription').value = ev.description || '';
}

function resetEventForm(){
  $('#eventId').value = '';
  $('#eventTitle').value = '';
  $('#eventType').value = 'lecture';
  $('#eventStart').value = '';
  $('#eventEnd').value = '';
  $('#eventCourseId').value = '';
  $('#eventDescription').value = '';
}

async function saveEvent(evt){
  evt.preventDefault();
  const id = $('#eventId').value;
  const body = {
    title: $('#eventTitle').value,
    description: $('#eventDescription').value || null,
    event_type: $('#eventType').value,
    start_datetime: toISOFromLocalInput($('#eventStart').value),
    end_datetime: $('#eventEnd').value ? toISOFromLocalInput($('#eventEnd').value) : null,
    course_id: $('#eventCourseId').value ? Number($('#eventCourseId').value) : null,
  };

  if(!body.start_datetime) throw new Error('Début invalide');

  if(id){
    await apiFetch(`/calendar/${id}`, { method:'PUT', body: body });
  }else{
    await apiFetch('/calendar/', { method:'POST', body });
  }

  await loadCalendar();
  resetEventForm();
}

async function deleteEvent(){
  const id = $('#eventId').value;
  if(!id) return;
  if(!confirm('Supprimer cet événement ?')) return;
  await apiFetch(`/calendar/${id}`, { method:'DELETE' });
  await loadCalendar();
  resetEventForm();
}

async function loadProfile(){
  await loadMe();
  renderProfile();
}

async function login(email, password){
  // OAuth2PasswordRequestForm uses form-urlencoded
  const form = new URLSearchParams();
  form.set('username', email);
  form.set('password', password);

  const data = await apiFetch('/auth/login', {
    method:'POST',
    headers: { 'Content-Type':'application/x-www-form-urlencoded' },
    body: form
  });

  setToken(data.access_token);
}

async function register(payload){
  await apiFetch('/auth/register', { method:'POST', body: payload });
}

async function init(){
  // router
  const navLogoutBtn = $$('.navlink[data-action="logout"]')[0];
  if(navLogoutBtn){ navLogoutBtn.id = 'navLogout'; }

  // nav
  $$('.navlink[data-route]').forEach(btn => btn.addEventListener('click', ()=> goto(btn.getAttribute('data-route'))));
  if(navLogoutBtn) navLogoutBtn.addEventListener('click', logout);

  // toggles auth
  $$('button[data-toggle]').forEach(btn => {
    btn.addEventListener('click', ()=>{
      const mode = btn.getAttribute('data-toggle');
      const loginForm = document.querySelector('[data-form="login"]');
      const regForm = document.querySelector('[data-form="register"]');
      if(mode === 'login'){
        loginForm.style.display = '';
        regForm.style.display = 'none';
      }else{
        loginForm.style.display = 'none';
        regForm.style.display = '';
      }
    });
  });

  // auth forms
  const loginForm = document.querySelector('[data-form="login"]');
  loginForm.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const email = $('#loginEmail').value;
    const password = $('#loginPassword').value;
    const t = $('[data-toast]');
    try{
      toast(t,'Connexion...', 'ok');
      await login(email, password);
      await loadProfile();
      if(navLogoutBtn) navLogoutBtn.style.display = '';
      goto('dashboard');
    }catch(err){
      toast(t, err.message, 'err');
    }
  });

  const registerForm = document.querySelector('[data-form="register"]');
  registerForm.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const t = $('[data-toast]');
    const payload = {
      email: $('#regEmail').value,
      username: $('#regUsername').value,
      full_name: $('#regFullName').value,
      password: $('#regPassword').value,
      // role omitted => default student
    };
    try{
      await register(payload);
      toast(t,'Compte créé. Connecte-toi maintenant.', 'ok');
      // swap to login
      document.querySelector('[data-toggle="login"]').click();
    }catch(err){
      toast(t, err.message, 'err');
    }
  });

  // dashboard refresh
  $('#btnRefresh').addEventListener('click', ()=> loadCourses().catch(console.error));
  $$('.quickbtn[data-go]').forEach(btn=> btn.addEventListener('click', ()=> goto(btn.getAttribute('data-go'))));

  // chat
  $('#btnNewSession').addEventListener('click', ()=> createSession().catch(console.error));
  $('#btnDeleteSession').addEventListener('click', ()=> deleteSession().catch(console.error));

  $('#chatForm').addEventListener('submit', async (e)=>{
    e.preventDefault();
    const ta = $('#chatMessage');
    const msg = ta.value.trim();
    if(!msg) return;
    ta.value = '';
    try{
      await sendMessage(msg);
    }catch(err){
      alert(err.message);
    }
  });

  // calendar
  $('#btnAddEvent').addEventListener('click', ()=>{
    resetEventForm();
  });
  $('#btnCancelEvent').addEventListener('click', ()=> resetEventForm());
  $('#eventForm').addEventListener('submit', saveEvent);

  // profile
  $('#profileForm').addEventListener('submit', async (e)=>{
    e.preventDefault();
    const t = $('[data-toast2]');
    try{
      const payload = {
        full_name: $('#pfFullName').value || null,
        email: $('#pfEmail').value || null,
        password: $('#pfPassword').value || null,
      };
      // remove null keys (backend accepts optional)
      const cleaned = {};
      for(const k of Object.keys(payload)){
        if(payload[k] !== null) cleaned[k] = payload[k];
      }

      await apiFetch('/users/me', { method:'PUT', body: cleaned });
      toast(t,'Profil mis à jour', 'ok');
      await loadProfile();
      $('#pfPassword').value = '';
    }catch(err){
      toast(t, err.message, 'err');
    }
  });

  // initial
  if(state.token){
    try{
      await loadProfile();
      if(navLogoutBtn) navLogoutBtn.style.display = '';
      goto('dashboard');
      return;
    }catch{
      setToken(null);
    }
  }
  showPage('auth');
}

init().catch(console.error);

function navSetup(){/* reserved */}


