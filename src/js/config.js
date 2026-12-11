// Site configuration, set at build time through environment variables
// (see .env.example). Nothing here is secret: it ends up in the browser.

/**
 * Where the contact form posts its JSON. Leave empty until a real destination
 * exists (a form service such as Formspree, or your own endpoint). While empty,
 * the form validates but never claims a message was sent.
 */
export const CONTACT_ENDPOINT = (import.meta.env.VITE_CONTACT_ENDPOINT || '').trim();

/** Optional address shown as an alternative while the form isn't connected. */
export const CONTACT_EMAIL = (import.meta.env.VITE_CONTACT_EMAIL || '').trim();
