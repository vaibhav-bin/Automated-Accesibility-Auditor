import { MongoClient, type Db, type Collection } from "mongodb";

const MONGO_URI =
  process.env.MONGO_URI ||
  "mongodb+srv://sainimalge13_db_user:fUiXpFqHQgWrZ3rQ@sai.k3woxaj.mongodb.net/accessibilityAuditor?appName=Sai";

let client: MongoClient | null = null;
let db: Db | null = null;

export async function getDb(): Promise<Db> {
  if (db) return db;
  client = new MongoClient(MONGO_URI);
  await client.connect();
  db = client.db("accessibilityAuditor");

  // Create TTL index: auto-delete audits after 24 hours
  const audits = db.collection("audits");
  await audits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => undefined);
  await audits.createIndex({ url: 1, expiresAt: 1 }).catch(() => undefined);

  const fixes = db.collection("fixes");
  await fixes.createIndex({ key: 1 }).catch(() => undefined);
  await fixes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => undefined);

  // PDF Cache — auto-delete after 24h
  const pdfCache = db.collection("pdfCache");
  await pdfCache.createIndex({ key: 1 }).catch(() => undefined);
  await pdfCache.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => undefined);

  // Scan history — no TTL, persisted long-term for trend charts
  const history = db.collection("scanHistory");
  await history.createIndex({ url: 1, scannedAt: -1 }).catch(() => undefined);
  await history.createIndex({ scannedAt: -1 }).catch(() => undefined);

  // Shared reports with 30 day TTL
  const sharedReports = db.collection("sharedReports");
  await sharedReports.createIndex({ id: 1 }, { unique: true }).catch(() => undefined);
  await sharedReports.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => undefined);

  console.log("Connected to MongoDB Atlas");
  return db;
}

export async function getCachedAudit(url: string) {
  const db = await getDb();
  return db.collection("audits").findOne({
    url,
    expiresAt: { $gt: new Date() },
  });
}

export async function storeAudit(url: string, report: any) {
  const db = await getDb();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
  await db.collection("audits").updateOne(
    { url },
    { $set: { url, report, createdAt: new Date(), expiresAt } },
    { upsert: true },
  );
}

export async function getCachedFix(key: string) {
  const db = await getDb();
  return db.collection("fixes").findOne({
    key,
    expiresAt: { $gt: new Date() },
  });
}

export async function storeFix(key: string, fix: any) {
  const db = await getDb();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  await db.collection("fixes").updateOne(
    { key },
    { $set: { key, fix, createdAt: new Date(), expiresAt } },
    { upsert: true },
  );
}

export async function getCachedPdf(key: string) {
  const db = await getDb();
  return db.collection("pdfCache").findOne({
    key,
    expiresAt: { $gt: new Date() },
  });
}

export async function storePdf(key: string, pdf: Buffer) {
  const db = await getDb();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
  await db.collection("pdfCache").updateOne(
    { key },
    { $set: { key, pdf, createdAt: new Date(), expiresAt } },
    { upsert: true },
  );
}

/* ═══════════════════════════════════════════════════════
   Scan History — persistent score trend data
   ═══════════════════════════════════════════════════════ */
export async function storeScanHistory(url: string, score: number, violationCount: number) {
  const db = await getDb();
  await db.collection("scanHistory").insertOne({
    url,
    score,
    violationCount,
    scannedAt: new Date(),
  });
}

export async function getScanHistory(url?: string, limit = 30) {
  const db = await getDb();
  const filter = url ? { url } : {};
  return db
    .collection("scanHistory")
    .find(filter)
    .sort({ scannedAt: -1 })
    .limit(limit)
    .toArray();
}

/* ═══════════════════════════════════════════════════════
   Shared Reports — generated via nanoid, 30 day TTL
   ═══════════════════════════════════════════════════════ */
export async function storeSharedReport(id: string, url: string, report: any) {
  const db = await getDb();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
  await db.collection("sharedReports").insertOne({
    id,
    url,
    report,
    createdAt: new Date(),
    expiresAt,
  });
}

export async function getSharedReport(id: string) {
  const db = await getDb();
  return db.collection("sharedReports").findOne({ id });
}
