import fs from "node:fs";
import path from "node:path";

// Resultado de la revisión de cada chat: bien o con error, y una nota.
export class ReviewStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = {};
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) return;
    try { this.data = JSON.parse(fs.readFileSync(filePath, "utf8")) || {}; }
    catch (error) {
      fs.renameSync(filePath, `${filePath}.danado-${Date.now()}`);
      console.error("Auditoría: el archivo estaba dañado y se guardó aparte:", error.message);
    }
  }
  get(id) { return this.data[String(id)] || null; }
  set(id, { result, note, activityAt, by = null }) {
    if (result === null) delete this.data[String(id)];
    else {
      if (!["bien", "error"].includes(result)) throw new Error("Elige si el chat está bien o tiene un error");
      this.data[String(id)] = { result, note: String(note || "").trim().slice(0, 2000), at: new Date().toISOString(), by, activity_at: Number(activityAt) || 0 };
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmp, this.filePath);
    return this.get(id);
  }
}
