/**
 * Orden 184 (A): las pantallas de /app/*.html NO se envían sin sesión.
 *
 * Antes el HTML se entregaba a cualquiera y requerirSesionApp() (public/app/app-comun.js) lo echaba a /login.html DESPUÉS de pintarlo: se veía un
 * destello de la app antes del login («el salto»). Aquí el servidor responde 302 a /login.html ANTES de mandar el HTML.
 *
 * Va en app.js ANTES de express.static (y de las puertas de complementos). Solo toca GET/HEAD de /app/<algo>.html.
 *
 * PÁGINAS PÚBLICAS DENTRO DE /app/: NINGUNA. Las 44 pantallas llaman a requerirSesionApp() (directo o por admin-nav.js / candidato-nav.js).
 * Lo público de verdad vive fuera de /app/ y no pasa por aquí: login.html, forgot-password, reset-password, suspendida, /i/<código>
 * (inscripción por QR), /t/<código> (conductor), la página «Ya voté» de /i y los archivos estáticos (css, js, img, manifest, iconos).
 *
 * La sesión se mira con `req.session.usuario` (cookie). El X-Device-Token es un ENCABEZADO que el navegador no manda al navegar, así que una
 * cuenta guardada en el dispositivo cuya cookie venció pasa por /login.html, que la reanuda sin pedir clave.
 */
'use strict';

const PUBLICAS = new Set([]);

/** Estas no pueden quedar en caché del navegador: dependen de la sesión. */
function esPaginaApp(ruta) {
  return /^\/app\/[^/]+\.html$/i.test(ruta);
}

function paginasDeAppConSesion(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const ruta = String(req.path || '');
  if (!esPaginaApp(ruta) || PUBLICAS.has(ruta.toLowerCase())) return next();
  if (req.session && req.session.usuario) {
    res.set('Cache-Control', 'private, no-cache');
    return next();
  }
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  return res.redirect(302, '/login.html');
}

/**
 * A dónde manda el SERVIDOR al candidato (y al administrador que es el candidato) con sesión viva, sin pasar por /login.html.
 * Es lo que calcula irDondeCorresponde() (public/login.html), con la única diferencia de que el servidor no ve el ancho de la pantalla:
 * «celular» se aproxima con Sec-CH-UA-Mobile / el User-Agent. Un navegador de escritorio con la ventana angosta, o la app instalada
 * en un computador, quedan como computador (panel); para ellos login.html sigue disponible.
 */
function esCelularPorEncabezados(req) {
  const m = req.get('sec-ch-ua-mobile');
  if (m) return m.trim() === '?1';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(req.get('user-agent') || '');
}

function destinoCandidato(usuario, req) {
  if (!usuario) return null;
  if (usuario.solo_candidato) return '/app/candidato.html';
  const esCandidato = usuario.rol === 'candidato' || (usuario.rol === 'admin' && Number(usuario.es_candidato));
  if (!esCandidato) return null;
  return esCelularPorEncabezados(req) ? '/app/candidato.html' : '/dashboard.html';
}

module.exports = { paginasDeAppConSesion, destinoCandidato, esCelularPorEncabezados };
