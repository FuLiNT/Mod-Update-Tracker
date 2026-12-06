'use strict';

const COLUMNS = [
  'Name', 'Type', 'Source', 'Last update', 'Version', 'Minecraft versions',
  'Channel', 'Downloads', 'Status', 'Note', 'URL',
];

// A leading = + - @ (or tab/CR) makes spreadsheets run the cell as a formula.
function cell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Build a CSV document for the tracked list. Rows end with CRLF.
 * @param {import('./tracker').TrackedEntry[]} entries
 * @returns {string}
 */
function entriesToCsv(entries) {
  const rows = [COLUMNS];
  for (const e of entries) {
    const latest = e.latest;
    rows.push([
      e.name,
      e.kind,
      e.source,
      latest ? latest.publishedAt : '',
      latest ? latest.versionName : '',
      latest && Array.isArray(latest.gameVersions) ? latest.gameVersions.join(' ') : '',
      latest ? latest.channel : '',
      e.stats && Number.isFinite(e.stats.downloads) ? e.stats.downloads : '',
      e.status || 'none',
      e.note || '',
      e.url || '',
    ]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

module.exports = { entriesToCsv };
