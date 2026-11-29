'use strict';

/** Converte a URL de sinalização na URL base do feed de atualizações. */
function feedFromSignaling(raw) {
  if (!raw) return '';
  try {
    const url = new URL(String(raw));
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)) return '';
    url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:';
    url.pathname = '/updates';
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

module.exports = { feedFromSignaling };
