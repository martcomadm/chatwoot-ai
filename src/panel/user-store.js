import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const SESSION_MS = 12 * 60 * 60 * 1000, WINDOW_MS = 15 * 60 * 1000;
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin letras que se confunden
export const MIN_PASSWORD = 10;

// Qué puede ver y hacer cada nivel.
export const ROLES = {
  admin: ["advisors", "audit", "stats", "team", "users"],
  supervisor: ["advisors", "audit", "stats", "team"],
  auditor: ["audit"],
};

const sha = value => createHash("sha256").update(String(value)).digest("hex");
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const cleanUsername = value => String(value || "").trim().toLowerCase();

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: (await derive(String(password), salt, 32)).toString("hex") };
}
async function matches(password, { salt, hash }) {
  return timingSafeEqual(await derive(String(password), salt, 32), Buffer.from(hash, "hex"));
}
const DUMMY = { salt: "00", hash: "00".repeat(32) };
const temporary = () => Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

// Las contraseñas se guardan con scrypt y las sesiones como huella: el archivo no sirve para entrar.
export class UserStore {
  constructor(filePath, { masterKey = "", now = Date.now } = {}) {
    Object.assign(this, { filePath, masterKey, now, users: [], sessions: {} });
    this.attempts = new Map();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, "utf8"));
      this.users = saved.users || []; this.sessions = saved.sessions || {};
    } catch (error) {
      fs.renameSync(filePath, `${filePath}.danado-${Date.now()}`);
      console.error("Usuarios: el archivo estaba dañado y se guardó aparte. Entra con la clave maestra:", error.message);
    }
  }
  write() {
    for (const [id, session] of Object.entries(this.sessions)) if (session.until <= this.now()) delete this.sessions[id];
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ users: this.users, sessions: this.sessions }, null, 2), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  view(user) { return { id: user.id, nombre: user.nombre, usuario: user.usuario, rol: user.rol, activo: user.activo, temporal: Boolean(user.temporal), ultimo: user.ultimo || null }; }
  list() { return this.users.map(user => this.view(user)).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")); }
  find(id) { const user = this.users.find(item => item.id === id); if (!user) throw fail("Ese usuario ya no existe", 404); return user; }

  // Máximo de intentos fallidos en 15 minutos, por equipo y por usuario.
  blocked(keys) {
    const since = this.now() - WINDOW_MS;
    for (const [key, times] of this.attempts) { const recent = times.filter(time => time > since); if (recent.length) this.attempts.set(key, recent); else this.attempts.delete(key); }
    return keys.some(([key, max]) => (this.attempts.get(key) || []).length >= max);
  }

  async login({ usuario, clave, ip = "" }) {
    const username = cleanUsername(usuario), password = String(clave || "");
    const keys = [[`ip:${ip}`, 20], [`par:${ip}:${username}`, 6], [`usuario:${username}`, 40]];
    if (this.blocked(keys)) throw fail("Demasiados intentos. Espera 15 minutos.", 429);
    // Se cuenta antes de revisar para que muchos intentos a la vez no se salten el límite.
    const mark = this.now();
    for (const [key] of keys) this.attempts.set(key, [...(this.attempts.get(key) || []), mark]);

    let user = null;
    if (password.length <= 200) {
      if (!username) { if (this.masterKey && timingSafeEqual(Buffer.from(sha(password)), Buffer.from(sha(this.masterKey)))) user = { master: true }; }
      else {
        const found = this.users.find(item => item.usuario === username);
        const ok = await matches(password, found?.password || DUMMY);
        if (found && ok && found.activo) user = found;
      }
    }
    if (!user) throw fail(username ? "Usuario o contraseña incorrectos." : "Clave incorrecta.", 401);
    for (const [key] of keys) { const left = (this.attempts.get(key) || []).filter(time => time !== mark); if (key.startsWith("par:")) this.attempts.delete(key); else this.attempts.set(key, left); }
    if (!user.master) user.ultimo = new Date(this.now()).toISOString();
    return this.open(user);
  }

  open(user) {
    const token = randomBytes(32).toString("hex");
    this.sessions[sha(token)] = { user: user.master ? "maestra" : user.id, master: user.master ? sha(this.masterKey) : undefined, until: this.now() + SESSION_MS };
    this.write();
    return { token, maxAge: SESSION_MS / 1000, user: this.session(token) };
  }

  session(token) {
    const session = token && this.sessions[sha(token)];
    if (!session || session.until <= this.now()) return null;
    if (session.user === "maestra") return this.masterKey && session.master === sha(this.masterKey) ? { id: "maestra", nombre: "Clave maestra", rol: "admin", maestra: true, temporal: false, vistas: ROLES.admin } : null;
    const user = this.users.find(item => item.id === session.user);
    return user?.activo ? { ...this.view(user), vistas: ROLES[user.rol] || [] } : null;
  }
  close(token) { if (token && this.sessions[sha(token)]) { delete this.sessions[sha(token)]; this.write(); } }
  closeAll(id, exceptToken = "") { for (const [key, session] of Object.entries(this.sessions)) if (session.user === id && key !== sha(exceptToken)) delete this.sessions[key]; }

  async create({ nombre, usuario, rol }) {
    const name = String(nombre || "").trim().slice(0, 80), username = cleanUsername(usuario);
    if (!name) throw fail("Escribe el nombre");
    if (!/^[a-z0-9._@-]{3,60}$/.test(username)) throw fail("El usuario debe tener al menos 3 letras o números, sin espacios ni acentos");
    if (!Object.hasOwn(ROLES, rol)) throw fail("Elige un nivel de acceso");
    const clave = temporary(), password = await hashPassword(clave);
    if (this.users.some(item => item.usuario === username)) throw fail("Ese usuario ya existe");
    const user = { id: randomBytes(8).toString("hex"), nombre: name, usuario: username, rol, activo: true, temporal: true, password, creado: new Date(this.now()).toISOString() };
    this.users.push(user); this.write();
    return { user: this.view(user), clave };
  }

  // Siempre queda al menos un administrador activo.
  guardAdmin(user) {
    if (user.rol === "admin" && user.activo && !this.users.some(item => item !== user && item.rol === "admin" && item.activo)) throw fail("Debe quedar al menos un administrador activo");
  }
  update(id, { rol, activo }, actorId) {
    const user = this.find(id);
    if (id === actorId) throw fail("No puedes cambiar tu propio acceso");
    if (rol !== undefined && !Object.hasOwn(ROLES, rol)) throw fail("Elige un nivel de acceso");
    if ((rol !== undefined && rol !== "admin") || activo === false) this.guardAdmin(user);
    if (rol !== undefined) user.rol = rol;
    if (activo !== undefined) { user.activo = activo === true; if (!user.activo) this.closeAll(id); }
    this.write();
    return this.view(user);
  }
  remove(id, actorId) {
    const user = this.find(id);
    if (id === actorId) throw fail("No puedes eliminar tu propio acceso");
    this.guardAdmin(user);
    this.users = this.users.filter(item => item !== user); this.closeAll(id); this.write();
  }
  async reset(id) {
    const clave = temporary(), password = await hashPassword(clave), user = this.find(id);
    Object.assign(user, { password, temporal: true }); this.closeAll(id); this.write();
    return { user: this.view(user), clave };
  }
  async changePassword(id, { actual, nueva }, token) {
    const user = this.find(id), next = String(nueva || "");
    const key = `cambio:${id}`;
    if (this.blocked([[key, 6]])) throw fail("Demasiados intentos. Espera 15 minutos.", 429);
    if (!await matches(String(actual || "").slice(0, 200), user.password)) { this.attempts.set(key, [...(this.attempts.get(key) || []), this.now()]); throw fail("La contraseña actual no es correcta"); }
    if (next.length < MIN_PASSWORD || next.length > 200) throw fail(`La contraseña nueva debe tener al menos ${MIN_PASSWORD} caracteres`);
    if (next === String(actual) || cleanUsername(next) === user.usuario) throw fail("Elige una contraseña distinta");
    Object.assign(user, { password: await hashPassword(next), temporal: false });
    this.closeAll(id, token); this.write();
  }
}
