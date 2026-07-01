import sql from "mssql";
import dotenv from "dotenv";

dotenv.config();

const dbInstance = process.env.DB_INSTANCE?.trim();

const options: sql.config["options"] = {
  encrypt: process.env.DB_ENCRYPT === "true",
  trustServerCertificate: process.env.DB_TRUST_CERT === "true"
};

if (dbInstance) {
  options.instanceName = dbInstance;
}

const config: sql.config = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER || "localhost",
  database: process.env.DB_DATABASE || "FreightJobApproval",
  options
};

if (!dbInstance) {
  config.port = Number(process.env.DB_PORT || 1433);
}

let pool: sql.ConnectionPool | null = null;

export async function getPool() {
  if (pool?.connected) return pool;
  pool = await sql.connect(config);
  return pool;
}

export { sql };
