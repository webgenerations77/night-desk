/** What every page shares: the shell, the night scene, and the files the browser asks for. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';

const TYPES = {
  '/style.css': 'text/css; charset=utf-8',
  '/scene.js': 'text/javascript; charset=utf-8',
  '/sc-logo.png': 'image/png',
  '/fonts/anybody.woff2': 'font/woff2',
  '/fonts/atkinson.woff2': 'font/woff2',
};
const assets = new Map(
  Object.entries(TYPES).map(([path, type]) => [path, { type, body: readFileSync(new URL(`../public${path}`, import.meta.url)) }]),
);
// A changed file gets a new address, so a phone never shows an old look.
const version = (path: string) => `${path}?v=${createHash('sha256').update(assets.get(path)?.body ?? '').digest('hex').slice(0, 8)}`;
const STYLE = version('/style.css');
const SCENE = version('/scene.js');

export function sendAsset(res: ServerResponse, path: string): boolean {
  const asset = assets.get(path);
  if (!asset) return false;
  res
    .writeHead(200, { 'content-type': asset.type, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' })
    .end(asset.body);
  return true;
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const prettyPhone = (phone: string) => phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');

export type Scene = {
  /** How far down the water starts, 0 to 1. */
  horizon: number;
  moon: [x: number, y: number];
  moonLevel?: number;
  /** 0 is night, 1 is sunrise. */
  dawn?: number;
  /** Where a caller's light waits until they say which rental they are in. */
  lantern?: number;
  /**
   * state: 0 dark, 1 lamp, 2 emergency. level: how far the light reaches across the water.
   * rental: its place in the rentals list, so a live call lights the right window. onCall: where the on-call person sleeps.
   */
  houses: { x: number; state: 0 | 1 | 2; level?: number; rental?: number; onCall?: true }[];
};
export const canvas = (scene: Scene, className = '') =>
  `<canvas aria-hidden="true"${className ? ` class="${className}"` : ''} data-scene="${escapeHtml(JSON.stringify(scene))}"></canvas>`;

/** The small house beside a list item, its window dark (0), lit (1) or red (2). */
export const house = (light: 0 | 1 | 2) =>
  `<svg class="house lit-${light}" viewBox="0 0 28 28" aria-hidden="true"><path d="M3 11.500 14 4l11 7.500M5.500 11v9h17v-9M8 20v5M20 20v5" fill="none" stroke="#7f979b" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/><path class="w" d="M10 12.500h8v4.500h-8z"/></svg>`;

export const PHONE =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h3l2 5-2.500 1.800a12 12 0 0 0 5.700 5.700L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/></svg>';

export const POWERED_BY = '<p><img src="/sc-logo.png" alt="" width="20" height="20">Powered by Spinach Creations</p>';

/** Fills in while somebody is on the phone. */
export const liveLine = (address: string, saved?: number) =>
  `<div class="live" data-live="${address}"${saved === undefined ? '' : ` data-saved="${saved}"`} hidden><b aria-hidden="true"></b><div role="status"></div></div>`;

export const page = (title: string, body: string, head = '<meta name="robots" content="noindex">') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#060b0e">${head}
<title>${escapeHtml(title)}</title><link rel="icon" href="/sc-logo.png">
<link rel="preload" href="/fonts/anybody.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${STYLE}"><script src="${SCENE}" type="module"></script></head>
<body>${body}</body></html>`;

export const show = (res: ServerResponse, status: number, html: string) =>
  res
    .writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    })
    .end(html);
