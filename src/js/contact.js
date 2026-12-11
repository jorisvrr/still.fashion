// Demo request form (For brands): inline validation, honest status messages.
// Sends only when CONTACT_ENDPOINT is configured; otherwise it says so.

import { CONTACT_ENDPOINT, CONTACT_EMAIL } from './config.js';

const form = document.getElementById('contact-form');
const statusBox = document.getElementById('form-status');
const submit = document.getElementById('submit');
const submitLabel = submit.querySelector('.submit-label');
const notice = document.getElementById('config-notice');
const sent = document.getElementById('sent');
const message = form.elements.message;
const count = document.getElementById('message-count');

const connected = Boolean(CONTACT_ENDPOINT);

function emailLink() {
  if (!CONTACT_EMAIL) return '';
  const a = document.createElement('a');
  a.href = `mailto:${CONTACT_EMAIL}`;
  a.textContent = CONTACT_EMAIL;
  a.className = 'text-link';
  return a.outerHTML;
}

if (!connected) {
  notice.hidden = false;
  notice.innerHTML = `<strong>This form isn’t connected yet.</strong> Requests can’t be sent from this page until a destination is set up.${CONTACT_EMAIL ? ` You can email ${emailLink()} instead.` : ''}`;
}

const rules = {
  name: (v) => (!v.trim() ? 'Enter your name.' : ''),
  email: (v) => {
    if (!v.trim()) return 'Enter your work email.';
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Enter an email address like name@brand.com.';
  },
  company: (v) => (!v.trim() ? 'Enter the name of your brand.' : ''),
  website: (v) => {
    const t = v.trim();
    if (!t) return '';
    try {
      const url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
      return url.hostname.includes('.') ? '' : 'Enter a web address like brand.com, or leave this empty.';
    } catch {
      return 'Enter a web address like brand.com, or leave this empty.';
    }
  },
  message: (v) => {
    const n = v.trim().length;
    if (!n) return 'Tell us a little about your collection.';
    if (n < 20) return `Add a little more detail (at least 20 characters, ${20 - n} to go).`;
    return '';
  },
  consent: (_, el) => (el.checked ? '' : 'Tick this box so we can reply to you.'),
};

const touched = new Set();

function validateField(name) {
  const el = form.elements[name];
  const error = document.getElementById(`${name}-error`);
  const msg = rules[name](el.value, el);
  el.setAttribute('aria-invalid', String(Boolean(msg)));
  error.textContent = msg;
  error.hidden = !msg;
  return !msg;
}

for (const name of Object.keys(rules)) {
  const el = form.elements[name];
  // Validate when leaving a field, then live once a field has shown an error.
  el.addEventListener('blur', () => {
    if (el.value.trim() || touched.has(name)) { touched.add(name); validateField(name); }
  });
  el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
    if (touched.has(name)) validateField(name);
  });
}

message.addEventListener('input', () => {
  count.textContent = message.value.length.toLocaleString('en-GB');
});

function showStatus(kind, html) {
  statusBox.className = `form-status ${kind}`;
  statusBox.innerHTML = html;
  statusBox.hidden = false;
}

function setSending(on) {
  submit.disabled = on;
  submit.classList.toggle('is-sending', on);
  submitLabel.textContent = on ? 'Sending…' : 'Request a demo';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const names = Object.keys(rules);
  names.forEach((n) => touched.add(n));
  const invalid = names.filter((n) => !validateField(n));
  if (invalid.length) {
    showStatus('error', invalid.length === 1
      ? 'Check the highlighted field.'
      : `Check the ${invalid.length} highlighted fields.`);
    form.elements[invalid[0]].focus();
    return;
  }
  if (form.elements.fax.value) return; // likely a bot; do nothing

  if (!connected) {
    showStatus('info', `<strong>Not sent.</strong> This form isn’t connected to an inbox yet, so your request has stayed on this page.${CONTACT_EMAIL ? ` Email ${emailLink()} instead; your text is still in the form to copy.` : ' Your text is still in the form.'}`);
    statusBox.focus();
    return;
  }

  const data = {
    name: form.elements.name.value.trim(),
    email: form.elements.email.value.trim(),
    company: form.elements.company.value.trim(),
    website: form.elements.website.value.trim(),
    collection: form.elements.collection.value,
    message: form.elements.message.value.trim(),
    page: location.pathname,
  };

  setSending(true);
  statusBox.hidden = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(CONTACT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    form.hidden = true;
    document.getElementById('sent-title').textContent = 'Request sent.';
    document.getElementById('sent-text').textContent =
      `Thanks, ${data.name.split(' ')[0]}. Your request has been sent, and we’ll reply to ${data.email}.`;
    sent.hidden = false;
    sent.focus();
  } catch (err) {
    console.warn('[wardrobe] contact form:', err);
    showStatus('error', `<strong>Your request wasn’t sent.</strong> Check your connection and try again.${CONTACT_EMAIL ? ` If it keeps failing, email ${emailLink()}.` : ''}`);
    statusBox.focus();
  } finally {
    clearTimeout(timeout);
    setSending(false);
  }
});
