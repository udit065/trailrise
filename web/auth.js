/* auth.js: the full screen sign in and sign up view. One view, two modes.
   Shown when the phone has no saved session (after cloud.loaded), hidden once cloud.user is set. Uses window.cloud. */
(function () {
'use strict';
if (!window.cloud) return;
const cloud = window.cloud;
const $ = id => document.getElementById(id);
const REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

const COPY = {
  up: { title: 'Create account', lede: 'Keep your goals with you on every phone you sign in on.', go: 'Create account', busy: 'Creating your account', q: 'Already have an account?', tog: 'Sign in' },
  in: { title: 'Sign in', lede: 'Welcome back. Pick up where you left off.', go: 'Sign in', busy: 'Signing in', q: 'New to Trailrise?', tog: 'Create an account' }
};
const ERR = {
  name: 'Add your name. We use it to greet you.',
  email: 'Enter an email address, like name@example.com.',
  short: 'Use at least 8 characters.',
  pass: 'Enter your password.',
  email_taken: 'An account with this email already exists. Sign in instead.',
  wrong_login: 'That email and password do not match. Check them and try again.',
  invalid: 'Some details were not accepted. Check them and try again.',
  slow_down: 'Too many tries. Wait a minute, then try again.',
  unavailable: 'Trailrise cannot be reached right now. Check your internet and try again.'
};

let mode = 'up', busy = false, root = null, wakeTimer = null, hideTimer = null;

const SCENE = `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
<g class="a-sun"><circle cx="292" cy="150" r="66" fill="var(--sun)" opacity=".22"/><circle cx="292" cy="150" r="48" fill="var(--sun)" opacity=".35"/><circle cx="292" cy="150" r="33" fill="var(--sun)"/></g>
<path fill="var(--r5)" d="M-200 214Q-120 170-60 188T40 168Q80 150 118 176T214 172Q262 150 306 178T420 160Q500 150 620 196V300H-200z"/>
<path fill="var(--r2)" d="M-200 236Q-100 206-20 214Q40 204 84 184Q104 176 126 194Q170 222 226 212T350 196Q400 190 470 214T620 220V300H-200z"/>
<path fill="var(--ry)" d="M-200 262Q-80 240 0 246Q70 240 120 218Q150 204 172 182Q182 172 192 184Q214 214 250 228T360 240Q440 236 620 250V300H-200z"/>
<path fill="var(--rw)" d="M-200 280Q-60 252 40 262T210 264Q300 246 400 264T620 262V300H-200z"/>
<path class="a-road" d="M150 300C182 290 128 272 160 252S206 226 178 204S150 184 186 166" fill="none" stroke="var(--road)" stroke-width="11" stroke-linecap="round"/>
<path d="M150 300C182 290 128 272 160 252S206 226 178 204S150 184 186 166" fill="none" stroke="var(--sun)" stroke-opacity=".7" stroke-width="2" stroke-dasharray="1 8" stroke-linecap="round"/>
<path fill="var(--bg)" d="M-200 294Q-40 276 90 286T320 284Q440 276 620 292V301H-200z"/>
</svg>`;

function build() {
  root = document.createElement('div');
  root.id = 'auth';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'auth-title');
  root.innerHTML = `
<div class="auth-inner">
  <div class="auth-scene">
    ${SCENE}
    <div class="auth-brand"><img src="icons/icon.svg" alt="" width="40" height="40"><span>Trailrise</span></div>
  </div>
  <div class="auth-body">
    <div class="auth-card">
      <h1 id="auth-title" tabindex="-1">Create account</h1>
      <p class="auth-lede" id="auth-lede"></p>
      <p class="auth-wake" id="auth-wake" role="status" hidden><span class="auth-dot" aria-hidden="true"></span>Waking up the server. The first start can take up to a minute.</p>
      <form id="auth-form" class="auth-form" novalidate>
        <div class="auth-field" id="auth-name-field">
          <label for="auth-name">Your name</label>
          <input id="auth-name" name="name" autocomplete="name" autocapitalize="words" enterkeyhint="next" maxlength="80" spellcheck="false" aria-describedby="auth-name-err">
          <p class="auth-err" id="auth-name-err" role="status"></p>
        </div>
        <div class="auth-field">
          <label for="auth-email">Email</label>
          <input id="auth-email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" maxlength="200" aria-describedby="auth-email-err">
          <p class="auth-err" id="auth-email-err" role="status"></p>
        </div>
        <div class="auth-field">
          <label for="auth-pass">Password</label>
          <div class="auth-pw">
            <input id="auth-pass" name="password" type="password" autocomplete="current-password" enterkeyhint="go" maxlength="200" aria-describedby="auth-pass-hint auth-pass-err">
            <button type="button" id="auth-show" aria-controls="auth-pass" aria-pressed="false">Show</button>
          </div>
          <p class="auth-hint" id="auth-pass-hint">At least 8 characters.</p>
          <p class="auth-err" id="auth-pass-err" role="status"></p>
        </div>
        <p class="auth-alert" id="auth-alert" role="alert"></p>
        <button class="auth-go" id="auth-go" type="submit"><span>Create account</span></button>
      </form>
      <p class="auth-switch"><span id="auth-q">Already have an account?</span> <button type="button" id="auth-toggle">Sign in</button></p>
    </div>
  </div>
</div>`;
  document.body.appendChild(root);
  $('auth-form').addEventListener('submit', submit);
  $('auth-toggle').addEventListener('click', () => { if (!busy) setMode(mode === 'up' ? 'in' : 'up'); });
  $('auth-show').addEventListener('click', () => {
    const p = $('auth-pass'), b = $('auth-show'), shown = p.type === 'text';
    p.type = shown ? 'password' : 'text';
    b.textContent = shown ? 'Show' : 'Hide';
    b.setAttribute('aria-pressed', String(!shown));
  });
  /* keep the focused field in view when the phone keyboard opens */
  root.addEventListener('focusin', e => {
    if (e.target.tagName === 'INPUT') setTimeout(() => { try { e.target.scrollIntoView({ block: 'center' }); } catch (err) { /* old browser */ } }, 320);
  });
  if (window.visualViewport) {
    const fit = () => { root.style.height = visualViewport.height + 'px'; root.style.top = visualViewport.offsetTop + 'px'; };
    visualViewport.addEventListener('resize', fit);
    visualViewport.addEventListener('scroll', fit);
    fit();
  }
}

function setMode(m) {
  mode = m;
  const c = COPY[m];
  $('auth-title').textContent = c.title;
  $('auth-lede').textContent = c.lede;
  $('auth-go').querySelector('span').textContent = c.go;
  $('auth-q').textContent = c.q;
  $('auth-toggle').textContent = c.tog;
  $('auth-name-field').hidden = m !== 'up';
  $('auth-name').required = m === 'up';
  $('auth-pass').setAttribute('autocomplete', m === 'up' ? 'new-password' : 'current-password');
  $('auth-pass-hint').hidden = m !== 'up';
  $('auth-pass').setAttribute('aria-describedby', m === 'up' ? 'auth-pass-hint auth-pass-err' : 'auth-pass-err');
  clearErrors();
}

function clearErrors() {
  for (const id of ['auth-name-err', 'auth-email-err', 'auth-pass-err']) $(id).textContent = '';
  for (const id of ['auth-name', 'auth-email', 'auth-pass']) $(id).removeAttribute('aria-invalid');
  $('auth-alert').textContent = '';
}
function fieldError(key, msg) {
  $('auth-' + key + '-err').textContent = msg;
  $('auth-' + key).setAttribute('aria-invalid', 'true');
}

/* returns the first field that needs fixing, after showing its message */
function check(name, email, pass) {
  let first = null;
  const flag = (el) => { if (!first) first = el; };
  if (mode === 'up' && !name) { fieldError('name', ERR.name); flag($('auth-name')); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fieldError('email', ERR.email); flag($('auth-email')); }
  if (mode === 'up' && pass.length < 8) { fieldError('pass', ERR.short); flag($('auth-pass')); }
  if (mode === 'in' && !pass) { fieldError('pass', ERR.pass); flag($('auth-pass')); }
  return first;
}

function setBusy(b) {
  busy = b;
  const go = $('auth-go');
  go.disabled = b;
  go.querySelector('span').textContent = b ? COPY[mode].busy : COPY[mode].go;
  $('auth-form').setAttribute('aria-busy', String(b));
  $('auth-toggle').disabled = b;
}

async function submit(e) {
  e.preventDefault();
  if (busy) return;
  clearErrors();
  const name = $('auth-name').value.trim(), email = $('auth-email').value.trim(), pass = $('auth-pass').value;
  const bad = check(name, email, pass);
  if (bad) { bad.focus(); return; }
  setBusy(true);
  wakeTimer = setTimeout(() => { $('auth-wake').hidden = false; }, 4000);
  try {
    if (mode === 'up') await cloud._signup(name, email, pass);
    else await cloud._login(email, pass);
    hide();
  } catch (err) {
    const code = err && err.code;
    if (code === 'email_taken') { fieldError('email', ERR.email_taken); $('auth-email').focus(); }
    else if (code === 'wrong_login') { $('auth-alert').textContent = ERR.wrong_login; $('auth-pass').focus(); }
    else if (code === 'slow_down') { $('auth-alert').textContent = ERR.slow_down; }
    else if (code === 'invalid') { $('auth-alert').textContent = ERR.invalid; }
    else { $('auth-alert').textContent = (err && err.message) || ERR.unavailable; }
  } finally {
    clearTimeout(wakeTimer);
    $('auth-wake').hidden = true;
    setBusy(false);
  }
}

function show() {
  if (!root.hidden) return;
  clearTimeout(hideTimer);
  root.classList.remove('leave');
  root.hidden = false;
  document.querySelectorAll('main, nav').forEach(e => { e.inert = true; });
  setMode(mode);
  $('auth-title').focus({ preventScroll: true });
}
function hide() {
  if (root.hidden) return;
  document.querySelectorAll('main, nav').forEach(e => { e.inert = false; });
  clearTimeout(hideTimer);
  if (REDUCED) { root.hidden = true; return; }
  root.classList.add('leave');
  hideTimer = setTimeout(() => { root.hidden = true; root.classList.remove('leave'); }, 300);
}

build();
setMode('up');
cloud.loaded.then(user => { if (!user) show(); });
cloud.onUser(user => { if (user) hide(); else show(); });
})();
