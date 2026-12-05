// Vigilancia del servidor de TesteApp (la ejecuta GitHub cada 5 minutos).
// - Comprueba que Supabase responde.
// - Si no responde, publica en incidencia.json un aviso FIRMADO: la app, al ver que no puede hablar con el
//   servidor y encontrar este aviso, deja estudiar sin conexión hasta 24 horas en lugar de 30 minutos.
// - Cuando vuelve, quita el aviso. Si el servidor está caído, la ejecución «falla» y GitHub te manda un correo.
import fs from 'node:fs'; import crypto from 'node:crypto';
const URL = process.env.SUPABASE_URL, CLAVE = process.env.SUPABASE_PUBLICA, FICHERO = 'incidencia.json';
const espera = ms => new Promise(r => setTimeout(r, ms));
async function responde() {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(URL + '/rest/v1/rpc/ver_reto', { method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { apikey: CLAVE, 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: 'SALUD0' }) });
      if (r.ok && (await r.json())?.existe === false) return true;
      console.log('Intento', i + 1, 'respuesta', r.status);
    } catch (e) { console.log('Intento', i + 1, 'error', e.message); }
    await espera(Number(process.env.VIGILANCIA_ESPERA ?? 20000));
  }
  return false;
}
function firmar(datos) {
  const jwk = JSON.parse(process.env.INCIDENCIA_CLAVE_PRIVADA || '{}');
  if (!jwk.d) throw new Error('Falta el secreto INCIDENCIA_CLAVE_PRIVADA en GitHub');
  const key = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const cuerpo = b({ alg: 'ES256', typ: 'JWT' }) + '.' + b(datos);
  return cuerpo + '.' + crypto.sign('sha256', Buffer.from(cuerpo), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
const actual = (() => { try { return JSON.parse(fs.readFileSync(FICHERO, 'utf8')); } catch { return { incidencia: false }; } })();
const ok = await responde(), ahora = Date.now();
if (!ok) {
  const quedan = (actual.hasta || 0) - ahora;
  if (!actual.incidencia || quedan < 6 * 3600e3) {
    const datos = { incidencia: true, desde: actual.incidencia ? actual.desde : ahora, hasta: ahora + 24 * 3600e3 };
    fs.writeFileSync(FICHERO, JSON.stringify({ ...datos, firma: firmar(datos) }) + '\n');
    console.log('Servidor caído: aviso de incidencia publicado');
  }
  process.exitCode = 1;
} else {
  if (actual.incidencia) { fs.writeFileSync(FICHERO, JSON.stringify({ incidencia: false, fin: ahora }) + '\n'); console.log('Servidor de vuelta: aviso retirado'); }
  else console.log('Servidor funcionando');
  // Una marca al día para que GitHub no desactive la vigilancia por falta de actividad.
  const hoy = new Date().toISOString().slice(0, 10), marca = '.github/ultima-comprobacion.txt';
  if ((fs.existsSync(marca) ? fs.readFileSync(marca, 'utf8').trim() : '') !== hoy) fs.writeFileSync(marca, hoy + '\n');
}
