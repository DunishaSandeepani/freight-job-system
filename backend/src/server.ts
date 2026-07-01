import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { getPool, sql } from "./db";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

type Role = "Sales Person" | "GM";
type ApprovalAction = "Approved" | "Rejected";

type AuthUser = {
  id: number;
  displayName: string;
  email: string | null;
  role: Role;
};

type CreateUserInput = {
  username?: string;
  name?: string;
  displayName?: string;
  email?: string;
  password?: string;
  role?: Role;
};

type AuthRequest = Request & {
  user?: AuthUser;
};

type ChargeInput = {
  description?: string;
  rate?: number | string;
  quantity?: number | string;
  unit?: string;
  currency?: string;
  party?: string;
  remarks?: string;
};

type JobInput = {
  jobNumber: string;
  jobDate: string;
  shipmentType: string;
  mode: string;
  direction?: string;
  customerName: string;
  shipperName?: string;
  consigneeName?: string;
  billedTo?: string;
  pol?: string;
  pod?: string;
  etd?: string;
  eta?: string;
  hblNumber?: string;
  vesselName?: string;
  term?: string;
  creditPeriod?: string;
  billingCurrency?: string;
  salesPerson?: string;
  originAgent?: string;
  coLoader?: string;
  submittedBy?: string;
  buyCharges?: ChargeInput[];
  sellCharges?: ChargeInput[];
  otherCharges?: ChargeInput[];
};

type EmailResult = {
  sent: boolean;
  message: string;
  to?: string[];
  subject?: string;
  body?: string;
};

function toNumber(value: unknown): number {
  const numberValue = Number(value || 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function nullableText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text.length === 0 ? null : text;
}

function nullableDate(value: unknown): string | null {
  const text = nullableText(value);
  return text || null;
}

function calculateTotals(buyCharges: ChargeInput[], sellCharges: ChargeInput[]) {
  const totalBuy = buyCharges.reduce((sum, c) => sum + toNumber(c.rate) * toNumber(c.quantity || 1), 0);
  const totalSell = sellCharges.reduce((sum, c) => sum + toNumber(c.rate) * toNumber(c.quantity || 1), 0);
  const grossProfit = totalSell - totalBuy;
  const grossProfitPercentage = totalSell > 0 ? (grossProfit / totalSell) * 100 : 0;

  return { totalBuy, totalSell, grossProfit, grossProfitPercentage };
}

function chargeHasContent(charge: ChargeInput) {
  return Boolean(
    nullableText(charge.description) ||
    toNumber(charge.rate) !== 0 ||
    toNumber(charge.quantity || 1) !== 1 ||
    nullableText(charge.party) ||
    nullableText(charge.remarks)
  );
}

const jwtSecret = process.env.JWT_SECRET || "change-this-to-a-long-random-secret-before-production";
const jwtExpiresIn = (process.env.JWT_EXPIRES_IN || "8h") as jwt.SignOptions["expiresIn"];
const smtpHost = process.env.SMTP_HOST || "";
const smtpPort = Number(process.env.SMTP_PORT || 587);
const smtpSecure = process.env.SMTP_SECURE === "true";
const smtpUser = process.env.SMTP_USER || "";
const systemEmail = process.env.SYSTEM_EMAIL || smtpUser;
const systemEmailName = process.env.SYSTEM_EMAIL_NAME || "Speedmark CIMS";
const smtpPassword = process.env.SMTP_PASSWORD || "";

async function ensureSchema() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID('dbo.AppUsers', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.AppUsers (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        DisplayName NVARCHAR(150) NOT NULL,
        Email NVARCHAR(200) NULL,
        RoleName NVARCHAR(50) NOT NULL,
        IsActive BIT NOT NULL DEFAULT 1,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
      );
    END
  `);

  await pool.request().query(`
    IF COL_LENGTH('dbo.AppUsers', 'Username') IS NULL
      ALTER TABLE dbo.AppUsers ADD Username NVARCHAR(100) NULL;
  `);

  await pool.request().query(`
    IF COL_LENGTH('dbo.AppUsers', 'PasswordHash') IS NULL
      ALTER TABLE dbo.AppUsers ADD PasswordHash NVARCHAR(255) NULL;
  `);

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'UX_AppUsers_Username' AND object_id = OBJECT_ID('dbo.AppUsers')
    )
      CREATE UNIQUE INDEX UX_AppUsers_Username ON dbo.AppUsers(Username) WHERE Username IS NOT NULL;
  `);

  await pool.request().query(`
    IF COL_LENGTH('dbo.JobRequests', 'SubmittedByUserId') IS NULL
      ALTER TABLE dbo.JobRequests ADD SubmittedByUserId INT NULL;
  `);
}

function signAccessToken(user: AuthUser) {
  return jwt.sign(
    { sub: user.id, displayName: user.displayName, email: user.email, role: user.role },
    jwtSecret,
    { expiresIn: jwtExpiresIn }
  );
}

function getBearerToken(req: Request) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" ? token : null;
}

async function requireAuth(req: AuthRequest, res: Response, next: express.NextFunction) {
  try {
    const token = getBearerToken(req);
    if (!token) {
      return res.status(401).json({ message: "Access token is required" });
    }

    const decoded = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId)) {
      return res.status(401).json({ message: "Invalid access token" });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input("id", sql.Int, userId)
      .query(`
        SELECT Id, DisplayName, Email, RoleName
        FROM dbo.AppUsers
        WHERE Id = @id AND IsActive = 1 AND RoleName IN ('Sales Person', 'GM')
      `);

    const row = result.recordset[0];
    if (!row) {
      return res.status(401).json({ message: "User is inactive or not allowed" });
    }

    req.user = {
      id: row.Id,
      displayName: row.DisplayName,
      email: row.Email,
      role: row.RoleName
    };
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired access token" });
  }
}

function requireRole(...roles: Role[]) {
  return (req: AuthRequest, res: Response, next: express.NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: "You do not have permission for this action" });
    }
    next();
  };
}

function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function createTransporter() {
  if (!smtpHost || !smtpUser || !smtpPassword) return null;

  return nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: {
      user: smtpUser,
      pass: smtpPassword
    }
  });
}

async function sendSystemEmail(to: string[], subject: string, text: string): Promise<EmailResult> {
  const recipients = to.filter((email) => validateEmail(email));
  if (recipients.length === 0) {
    const message = "No email recipients available. Please notify the user manually.";
    console.warn(message);
    return { sent: false, message };
  }

  const transporter = createTransporter();
  if (!transporter) {
    const message = "SMTP is not configured. Your email app was opened with the notification details.";
    console.warn(message);
    return { sent: false, message, to: recipients, subject, body: text };
  }

  try {
    await transporter.sendMail({
      from: `"${systemEmailName}" <${systemEmail}>`,
      sender: systemEmail,
      replyTo: systemEmail,
      to: recipients.join(","),
      subject,
      text
    });

    return { sent: true, message: "Email sent successfully" };
  } catch (error) {
    console.error("Email sending failed", error);
    return {
      sent: false,
      message: "Email failed. Your email app was opened with the notification details.",
      to: recipients,
      subject,
      body: text
    };
  }
}

async function getActiveEmailsByRole(role: Role) {
  const pool = await getPool();
  const result = await pool.request()
    .input("role", sql.NVarChar, role)
    .query(`
      SELECT Email
      FROM dbo.AppUsers
      WHERE IsActive = 1 AND RoleName = @role AND Email IS NOT NULL
    `);

  return result.recordset.map((row) => String(row.Email || "")).filter(Boolean);
}

function formatSubmissionDetails(body: JobInput) {
  return [
    `Job No: ${body.jobNumber}`,
    `Customer: ${body.customerName}`,
    `Shipment Type: ${body.shipmentType}`,
    `Mode: ${body.mode}`,
    `POL/POD: ${body.pol || "-"} / ${body.pod || "-"}`,
    `ETD/ETA: ${body.etd || "-"} / ${body.eta || "-"}`,
    `Shipper: ${body.shipperName || "-"}`,
    `Consignee: ${body.consigneeName || "-"}`
  ].join("\n");
}

function buildGmSubmissionEmail(body: JobInput) {
  return [
    "Dear Sir,",
    "",
    "A new form has been submitted for your approval.",
    "",
    formatSubmissionDetails(body),
    "",
    "Please review and take the necessary action.",
    "",
    "Thank you."
  ].join("\n");
}

function buildSalesApprovalEmail(salespersonName: string, comments: string | null) {
  return [
    `Dear ${salespersonName},`,
    "",
    "Your submitted form has been reviewed and approved by the General Manager.",
    "",
    comments ? `Approval Notes: ${comments}` : null,
    comments ? "" : null,
    "Thank you."
  ].filter((line): line is string => line !== null).join("\n");
}

app.get("/api/health", async (_req: Request, res: Response) => {
  try {
    await ensureSchema();
    const pool = await getPool();
    await pool.request().query("SELECT 1 AS ok");
    res.json({ status: "OK", message: "Freight Job API is running", database: "Connected" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: "ERROR", message: "API running but database connection failed" });
  }
});

app.post("/api/auth/login", async (req: Request, res: Response) => {
  try {
    await ensureSchema();
    const username = nullableText(req.body.username);
    const password = String(req.body.password || "");

    if (!username || !password) {
      return res.status(400).json({ message: "Display name and password are required" });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input("username", sql.NVarChar, username)
      .query(`
        SELECT Id, DisplayName, Email, RoleName, PasswordHash
        FROM dbo.AppUsers
        WHERE Username = @username AND IsActive = 1 AND RoleName IN ('Sales Person', 'GM')
      `);

    const row = result.recordset[0];
    if (!row?.PasswordHash || !(await bcrypt.compare(password, row.PasswordHash))) {
      return res.status(401).json({ message: "Invalid display name or password" });
    }

    const user: AuthUser = {
      id: row.Id,
      displayName: row.DisplayName,
      email: row.Email,
      role: row.RoleName
    };

    res.json({ accessToken: signAccessToken(user), user, systemEmail });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Login failed" });
  }
});

app.get("/api/auth/me", requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.user, systemEmail });
});

async function createUser(req: Request, res: Response) {
  try {
    await ensureSchema();

    const body = req.body as CreateUserInput;
    const password = String(body.password || "");
    const displayName = nullableText(body.name ?? body.displayName);
    const username = nullableText(body.username ?? displayName);
    const email = nullableText(body.email);
    const role = String(body.role || "") as Role;

    if (!displayName || !email || !password || !["Sales Person", "GM"].includes(role)) {
      return res.status(400).json({ message: "Name, email, password and Sales Person/GM role are required" });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ message: "Valid email is required" });
    }

    if (password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const pool = await getPool();
    const result = await pool.request()
      .input("username", sql.NVarChar, username)
      .input("displayName", sql.NVarChar, displayName)
      .input("email", sql.NVarChar, email)
      .input("role", sql.NVarChar, role)
      .input("passwordHash", sql.NVarChar, passwordHash)
      .query(`
        INSERT INTO dbo.AppUsers (Username, DisplayName, Email, RoleName, PasswordHash, IsActive)
        OUTPUT INSERTED.Id, INSERTED.Username, INSERTED.DisplayName, INSERTED.Email, INSERTED.RoleName
        VALUES (@username, @displayName, @email, @role, @passwordHash, 1)
      `);

    res.status(201).json({ user: result.recordset[0] });
  } catch (error: any) {
    console.error(error);
    const errorText = String(error?.message || error?.number || "").toLowerCase();
    if (error?.number === 2601 || error?.number === 2627 || errorText.includes("duplicate") || errorText.includes("unique")) {
      return res.status(409).json({ message: "Display name already exists" });
    }
    res.status(500).json({ message: "Failed to create user" });
  }
}

app.post("/api/users", createUser);
app.post("/api/admin/users", createUser);

app.get("/api/jobs/next-number", requireAuth, requireRole("Sales Person"), async (_req: AuthRequest, res: Response) => {
  try {
    const pool = await getPool();
    const year = new Date().getFullYear();

    const result = await pool.request()
      .input("prefix", sql.NVarChar, `JOB-${year}-%`)
      .query(`
        SELECT COUNT(*) + 1 AS NextNo
        FROM dbo.JobRequests
        WHERE JobNumber LIKE @prefix
      `);

    const nextNo = Number(result.recordset[0]?.NextNo || 1);
    res.json({ jobNumber: `JOB-${year}-${String(nextNo).padStart(4, "0")}` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to generate next job number" });
  }
});

app.get("/api/jobs", requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "All").trim();
    const user = req.user!;

    const pool = await getPool();
    const result = await pool.request()
      .input("search", sql.NVarChar, `%${search}%`)
      .input("status", sql.NVarChar, status)
      .input("userId", sql.Int, user.id)
      .input("displayName", sql.NVarChar, user.displayName)
      .input("role", sql.NVarChar, user.role)
      .query(`
        SELECT
          Id, JobNumber, JobDate, ShipmentType, Mode, Direction, Status,
          CustomerName, ShipperName, ConsigneeName, BilledTo,
          POL, POD, ETD, ETA,
          HBLNumber, VesselName,
          TermName, CreditPeriod,
          BillingCurrency, SalesPerson,
          OriginAgent, CoLoader,
          TotalBuy, TotalSell, GrossProfit, GrossProfitPercentage,
          SubmittedBy, SubmittedAt, ApprovedBy, ApprovedAt, GMComments,
          CreatedAt, UpdatedAt
        FROM dbo.JobRequests
        WHERE
          (@role = 'GM' OR SubmittedByUserId = @userId OR SubmittedBy = @displayName)
          AND
          (@status = 'All' OR Status = @status)
          AND (
            @search = '%%'
            OR JobNumber LIKE @search
            OR CustomerName LIKE @search
            OR ISNULL(ShipperName, '') LIKE @search
            OR ISNULL(ConsigneeName, '') LIKE @search
            OR ISNULL(HBLNumber, '') LIKE @search
            OR ISNULL(POL, '') LIKE @search
            OR ISNULL(POD, '') LIKE @search
            OR ShipmentType LIKE @search
            OR Status LIKE @search
          )
        ORDER BY CreatedAt DESC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to load jobs" });
  }
});

app.get("/api/jobs/:id", requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: "Invalid job id" });
    }

    const pool = await getPool();

    const job = await pool.request()
      .input("id", sql.Int, id)
      .input("userId", sql.Int, req.user!.id)
      .input("displayName", sql.NVarChar, req.user!.displayName)
      .input("role", sql.NVarChar, req.user!.role)
      .query(`SELECT * FROM dbo.JobRequests WHERE Id = @id`);

    if (job.recordset.length === 0) {
      return res.status(404).json({ message: "Job not found" });
    }

    const jobRow = job.recordset[0];
    if (
      req.user!.role === "Sales Person" &&
      jobRow.SubmittedByUserId !== req.user!.id &&
      jobRow.SubmittedBy !== req.user!.displayName
    ) {
      return res.status(403).json({ message: "You can only view your own jobs" });
    }

    const charges = await pool.request()
      .input("id", sql.Int, id)
      .query(`SELECT * FROM dbo.JobCharges WHERE JobRequestId = @id ORDER BY Id`);

    const history = await pool.request()
      .input("id", sql.Int, id)
      .query(`SELECT * FROM dbo.ApprovalHistory WHERE JobRequestId = @id ORDER BY ActionAt`);

    res.json({
      job: job.recordset[0],
      buyCharges: charges.recordset.filter((c) => c.ChargeType === "BUY"),
      sellCharges: charges.recordset.filter((c) => c.ChargeType === "SELL"),
      otherCharges: charges.recordset.filter((c) => c.ChargeType === "OTHER"),
      history: history.recordset
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to load job details" });
  }
});

app.post("/api/jobs", requireAuth, requireRole("Sales Person"), async (req: AuthRequest, res: Response) => {
  const body = req.body as JobInput;

  if (!body.jobNumber || !body.jobDate || !body.shipmentType || !body.mode || !body.customerName) {
    return res.status(400).json({ message: "Job number, job date, shipment type, mode and customer are required" });
  }

  const buyCharges = body.buyCharges || [];
  const sellCharges = body.sellCharges || [];
  const otherCharges = (body.otherCharges || []).filter(chargeHasContent);
  const totals = calculateTotals(buyCharges, sellCharges);

  try {
    const pool = await getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      const jobInsert = await new sql.Request(transaction)
        .input("JobNumber", sql.NVarChar, body.jobNumber)
        .input("JobDate", sql.Date, body.jobDate)
        .input("ShipmentType", sql.NVarChar, body.shipmentType)
        .input("Mode", sql.NVarChar, body.mode)
        .input("Direction", sql.NVarChar, nullableText(body.direction))
        .input("Status", sql.NVarChar, "Submitted")
        .input("CustomerName", sql.NVarChar, body.customerName)
        .input("ShipperName", sql.NVarChar, nullableText(body.shipperName))
        .input("ConsigneeName", sql.NVarChar, nullableText(body.consigneeName))
        .input("BilledTo", sql.NVarChar, nullableText(body.billedTo))
        .input("POL", sql.NVarChar, nullableText(body.pol))
        .input("POD", sql.NVarChar, nullableText(body.pod))
        .input("ETD", sql.Date, nullableDate(body.etd))
        .input("ETA", sql.Date, nullableDate(body.eta))
        .input("HBLNumber", sql.NVarChar, nullableText(body.hblNumber))
        .input("VesselName", sql.NVarChar, nullableText(body.vesselName))
        .input("TermName", sql.NVarChar, nullableText(body.term))
        .input("CreditPeriod", sql.NVarChar, nullableText(body.creditPeriod))
        .input("BillingCurrency", sql.NVarChar, nullableText(body.billingCurrency) || "LKR")
        .input("SalesPerson", sql.NVarChar, nullableText(body.salesPerson))
        .input("OriginAgent", sql.NVarChar, nullableText(body.originAgent))
        .input("CoLoader", sql.NVarChar, nullableText(body.coLoader))
        .input("TotalBuy", sql.Decimal(18, 2), totals.totalBuy)
        .input("TotalSell", sql.Decimal(18, 2), totals.totalSell)
        .input("GrossProfit", sql.Decimal(18, 2), totals.grossProfit)
        .input("GrossProfitPercentage", sql.Decimal(18, 2), totals.grossProfitPercentage)
        .input("SubmittedBy", sql.NVarChar, req.user!.displayName)
        .input("SubmittedByUserId", sql.Int, req.user!.id)
        .query(`
          INSERT INTO dbo.JobRequests (
            JobNumber, JobDate, ShipmentType, Mode, Direction, Status,
            CustomerName, ShipperName, ConsigneeName, BilledTo,
            POL, POD, ETD, ETA,
            HBLNumber, VesselName,
            TermName, CreditPeriod,
            BillingCurrency, SalesPerson, OriginAgent, CoLoader,
            TotalBuy, TotalSell, GrossProfit, GrossProfitPercentage,
            SubmittedBy, SubmittedByUserId, SubmittedAt
          )
          OUTPUT INSERTED.Id
          VALUES (
            @JobNumber, @JobDate, @ShipmentType, @Mode, @Direction, @Status,
            @CustomerName, @ShipperName, @ConsigneeName, @BilledTo,
            @POL, @POD, @ETD, @ETA,
            @HBLNumber, @VesselName,
            @TermName, @CreditPeriod,
            @BillingCurrency, @SalesPerson, @OriginAgent, @CoLoader,
            @TotalBuy, @TotalSell, @GrossProfit, @GrossProfitPercentage,
            @SubmittedBy, @SubmittedByUserId, SYSDATETIME()
          )
        `);

      const jobId = Number(jobInsert.recordset[0].Id);
      const allCharges = [
        ...buyCharges.map((c) => ({ ...c, chargeType: "BUY" })),
        ...sellCharges.map((c) => ({ ...c, chargeType: "SELL" })),
        ...otherCharges.map((c) => ({ ...c, chargeType: "OTHER" }))
      ];

      for (const charge of allCharges) {
        const isOtherCharge = charge.chargeType === "OTHER";
        const rate = toNumber(charge.rate);
        const quantity = isOtherCharge ? 1 : toNumber(charge.quantity || 1);
        const total = isOtherCharge ? rate : rate * quantity;
        const description = nullableText(charge.description) || "Charge";

        await new sql.Request(transaction)
          .input("JobRequestId", sql.Int, jobId)
          .input("ChargeType", sql.NVarChar, charge.chargeType)
          .input("Description", sql.NVarChar, description)
          .input("Rate", sql.Decimal(18, 2), rate)
          .input("Quantity", sql.Decimal(18, 2), quantity)
          .input("UnitName", sql.NVarChar, isOtherCharge ? "Total" : nullableText(charge.unit) || "Per Shipment")
          .input("Currency", sql.NVarChar, nullableText(charge.currency) || nullableText(body.billingCurrency) || "LKR")
          .input("Total", sql.Decimal(18, 2), total)
          .input("PartyName", sql.NVarChar, isOtherCharge ? null : nullableText(charge.party))
          .input("Remarks", sql.NVarChar, nullableText(charge.remarks))
          .query(`
            INSERT INTO dbo.JobCharges (
              JobRequestId, ChargeType, Description, Rate, Quantity,
              UnitName, Currency, Total, PartyName, Remarks
            )
            VALUES (
              @JobRequestId, @ChargeType, @Description, @Rate, @Quantity,
              @UnitName, @Currency, @Total, @PartyName, @Remarks
            )
          `);
      }

      await new sql.Request(transaction)
        .input("JobRequestId", sql.Int, jobId)
        .input("ActionName", sql.NVarChar, "Submitted for GM Approval")
        .input("PreviousStatus", sql.NVarChar, "Draft")
        .input("NewStatus", sql.NVarChar, "Submitted")
        .input("Comments", sql.NVarChar, "Submitted to GM for approval")
        .input("ActionBy", sql.NVarChar, req.user!.displayName)
        .query(`
          INSERT INTO dbo.ApprovalHistory (
            JobRequestId, ActionName, PreviousStatus, NewStatus, Comments, ActionBy
          )
          VALUES (
            @JobRequestId, @ActionName, @PreviousStatus, @NewStatus, @Comments, @ActionBy
          )
        `);

      await transaction.commit();

      const gmEmails = await getActiveEmailsByRole("GM");
      const email = await sendSystemEmail(
        gmEmails,
        "New Submission for Approval",
        buildGmSubmissionEmail(body)
      );

      res.status(201).json({ message: "Job submitted successfully", jobId, email });
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  } catch (error: any) {
    console.error(error);
    if (String(error?.message || "").includes("UNIQUE")) {
      return res.status(409).json({ message: "Job number already exists. Please refresh and try again." });
    }
    res.status(500).json({ message: "Failed to create job" });
  }
});

app.put("/api/jobs/:id", requireAuth, requireRole("Sales Person"), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const body = req.body as JobInput;

  if (!Number.isInteger(id)) {
    return res.status(400).json({ message: "Invalid job id" });
  }

  if (!body.jobDate || !body.shipmentType || !body.mode || !body.customerName) {
    return res.status(400).json({ message: "Job date, shipment type, mode and customer are required" });
  }

  const buyCharges = body.buyCharges || [];
  const sellCharges = body.sellCharges || [];
  const otherCharges = (body.otherCharges || []).filter(chargeHasContent);
  const totals = calculateTotals(buyCharges, sellCharges);

  try {
    const pool = await getPool();
    const current = await pool.request()
      .input("id", sql.Int, id)
      .input("userId", sql.Int, req.user!.id)
      .input("displayName", sql.NVarChar, req.user!.displayName)
      .query(`
        SELECT Id, Status, SubmittedByUserId, SubmittedBy
        FROM dbo.JobRequests
        WHERE Id = @id AND (SubmittedByUserId = @userId OR SubmittedBy = @displayName)
      `);

    const currentJob = current.recordset[0];
    if (!currentJob) {
      return res.status(404).json({ message: "Editable job not found" });
    }

    if (currentJob.Status === "Approved") {
      return res.status(403).json({ message: "Approved jobs cannot be edited" });
    }

    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      await new sql.Request(transaction)
        .input("id", sql.Int, id)
        .input("JobDate", sql.Date, body.jobDate)
        .input("ShipmentType", sql.NVarChar, body.shipmentType)
        .input("Mode", sql.NVarChar, body.mode)
        .input("Direction", sql.NVarChar, nullableText(body.direction))
        .input("Status", sql.NVarChar, "Submitted")
        .input("CustomerName", sql.NVarChar, body.customerName)
        .input("ShipperName", sql.NVarChar, nullableText(body.shipperName))
        .input("ConsigneeName", sql.NVarChar, nullableText(body.consigneeName))
        .input("BilledTo", sql.NVarChar, nullableText(body.billedTo))
        .input("POL", sql.NVarChar, nullableText(body.pol))
        .input("POD", sql.NVarChar, nullableText(body.pod))
        .input("ETD", sql.Date, nullableDate(body.etd))
        .input("ETA", sql.Date, nullableDate(body.eta))
        .input("HBLNumber", sql.NVarChar, nullableText(body.hblNumber))
        .input("VesselName", sql.NVarChar, nullableText(body.vesselName))
        .input("TermName", sql.NVarChar, nullableText(body.term))
        .input("CreditPeriod", sql.NVarChar, nullableText(body.creditPeriod))
        .input("BillingCurrency", sql.NVarChar, nullableText(body.billingCurrency) || "LKR")
        .input("SalesPerson", sql.NVarChar, nullableText(body.salesPerson))
        .input("OriginAgent", sql.NVarChar, nullableText(body.originAgent))
        .input("CoLoader", sql.NVarChar, nullableText(body.coLoader))
        .input("TotalBuy", sql.Decimal(18, 2), totals.totalBuy)
        .input("TotalSell", sql.Decimal(18, 2), totals.totalSell)
        .input("GrossProfit", sql.Decimal(18, 2), totals.grossProfit)
        .input("GrossProfitPercentage", sql.Decimal(18, 2), totals.grossProfitPercentage)
        .query(`
          UPDATE dbo.JobRequests
          SET
            JobDate = @JobDate,
            ShipmentType = @ShipmentType,
            Mode = @Mode,
            Direction = @Direction,
            Status = @Status,
            CustomerName = @CustomerName,
            ShipperName = @ShipperName,
            ConsigneeName = @ConsigneeName,
            BilledTo = @BilledTo,
            POL = @POL,
            POD = @POD,
            ETD = @ETD,
            ETA = @ETA,
            HBLNumber = @HBLNumber,
            VesselName = @VesselName,
            TermName = @TermName,
            CreditPeriod = @CreditPeriod,
            BillingCurrency = @BillingCurrency,
            SalesPerson = @SalesPerson,
            OriginAgent = @OriginAgent,
            CoLoader = @CoLoader,
            TotalBuy = @TotalBuy,
            TotalSell = @TotalSell,
            GrossProfit = @GrossProfit,
            GrossProfitPercentage = @GrossProfitPercentage,
            SubmittedAt = SYSDATETIME(),
            ApprovedBy = NULL,
            ApprovedAt = NULL,
            GMComments = NULL,
            UpdatedAt = SYSDATETIME()
          WHERE Id = @id
        `);

      await new sql.Request(transaction)
        .input("id", sql.Int, id)
        .query(`DELETE FROM dbo.JobCharges WHERE JobRequestId = @id`);

      const allCharges = [
        ...buyCharges.map((c) => ({ ...c, chargeType: "BUY" })),
        ...sellCharges.map((c) => ({ ...c, chargeType: "SELL" })),
        ...otherCharges.map((c) => ({ ...c, chargeType: "OTHER" }))
      ];

      for (const charge of allCharges) {
        const isOtherCharge = charge.chargeType === "OTHER";
        const rate = toNumber(charge.rate);
        const quantity = isOtherCharge ? 1 : toNumber(charge.quantity || 1);
        const total = isOtherCharge ? rate : rate * quantity;
        const description = nullableText(charge.description) || "Charge";

        await new sql.Request(transaction)
          .input("JobRequestId", sql.Int, id)
          .input("ChargeType", sql.NVarChar, charge.chargeType)
          .input("Description", sql.NVarChar, description)
          .input("Rate", sql.Decimal(18, 2), rate)
          .input("Quantity", sql.Decimal(18, 2), quantity)
          .input("UnitName", sql.NVarChar, isOtherCharge ? "Total" : nullableText(charge.unit) || "Per Shipment")
          .input("Currency", sql.NVarChar, nullableText(charge.currency) || nullableText(body.billingCurrency) || "LKR")
          .input("Total", sql.Decimal(18, 2), total)
          .input("PartyName", sql.NVarChar, isOtherCharge ? null : nullableText(charge.party))
          .input("Remarks", sql.NVarChar, nullableText(charge.remarks))
          .query(`
            INSERT INTO dbo.JobCharges (
              JobRequestId, ChargeType, Description, Rate, Quantity,
              UnitName, Currency, Total, PartyName, Remarks
            )
            VALUES (
              @JobRequestId, @ChargeType, @Description, @Rate, @Quantity,
              @UnitName, @Currency, @Total, @PartyName, @Remarks
            )
          `);
      }

      await new sql.Request(transaction)
        .input("JobRequestId", sql.Int, id)
        .input("ActionName", sql.NVarChar, "Edited and Resubmitted")
        .input("PreviousStatus", sql.NVarChar, currentJob.Status)
        .input("NewStatus", sql.NVarChar, "Submitted")
        .input("Comments", sql.NVarChar, "Sales person updated and resubmitted the job")
        .input("ActionBy", sql.NVarChar, req.user!.displayName)
        .query(`
          INSERT INTO dbo.ApprovalHistory (
            JobRequestId, ActionName, PreviousStatus, NewStatus, Comments, ActionBy
          )
          VALUES (
            @JobRequestId, @ActionName, @PreviousStatus, @NewStatus, @Comments, @ActionBy
          )
        `);

      await transaction.commit();

      const gmEmails = await getActiveEmailsByRole("GM");
      const email = await sendSystemEmail(
        gmEmails,
        "New Submission for Approval",
        buildGmSubmissionEmail(body)
      );

      res.json({ message: "Job updated and resubmitted successfully", email });
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to update job" });
  }
});

app.put("/api/jobs/:id/approval", requireAuth, requireRole("GM"), async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const action = String(req.body.action || "") as ApprovalAction;
    const comments = nullableText(req.body.comments);
    const actionBy = req.user!.displayName;

    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: "Invalid job id" });
    }

    if (!["Approved", "Rejected"].includes(action)) {
      return res.status(400).json({ message: "Invalid approval action" });
    }

    const pool = await getPool();
    const current = await pool.request()
      .input("id", sql.Int, id)
      .query(`SELECT Status, JobNumber, CustomerName, SubmittedByUserId, SubmittedBy FROM dbo.JobRequests WHERE Id = @id`);

    if (current.recordset.length === 0) {
      return res.status(404).json({ message: "Job not found" });
    }

    const currentJob = current.recordset[0];
    const previousStatus = currentJob.Status;

    if (previousStatus !== "Submitted") {
      return res.status(400).json({ message: "Only submitted jobs can be approved or rejected" });
    }

    await pool.request()
      .input("id", sql.Int, id)
      .input("status", sql.NVarChar, action)
      .input("comments", sql.NVarChar, comments)
      .input("approvedBy", sql.NVarChar, actionBy)
      .query(`
        UPDATE dbo.JobRequests
        SET
          Status = @status,
          GMComments = @comments,
          ApprovedBy = CASE WHEN @status = 'Approved' THEN @approvedBy ELSE ApprovedBy END,
          ApprovedAt = CASE WHEN @status = 'Approved' THEN SYSDATETIME() ELSE ApprovedAt END,
          UpdatedAt = SYSDATETIME()
        WHERE Id = @id
      `);

    await pool.request()
      .input("JobRequestId", sql.Int, id)
      .input("ActionName", sql.NVarChar, action)
      .input("PreviousStatus", sql.NVarChar, previousStatus)
      .input("NewStatus", sql.NVarChar, action)
      .input("Comments", sql.NVarChar, comments)
      .input("ActionBy", sql.NVarChar, actionBy)
      .query(`
        INSERT INTO dbo.ApprovalHistory (
          JobRequestId, ActionName, PreviousStatus, NewStatus, Comments, ActionBy
        )
        VALUES (
          @JobRequestId, @ActionName, @PreviousStatus, @NewStatus, @Comments, @ActionBy
        )
      `);

    const salesEmailResult = await pool.request()
      .input("submittedByUserId", sql.Int, currentJob.SubmittedByUserId)
      .input("submittedBy", sql.NVarChar, currentJob.SubmittedBy)
      .query(`
        SELECT TOP 1 Email
        FROM dbo.AppUsers
        WHERE IsActive = 1
          AND RoleName = 'Sales Person'
          AND (
            Id = @submittedByUserId
            OR DisplayName = @submittedBy
          )
          AND Email IS NOT NULL
      `);

    const salesEmailBody = action === "Approved"
      ? buildSalesApprovalEmail(currentJob.SubmittedBy || "Salesperson", comments)
      : [
          `Dear ${currentJob.SubmittedBy || "Salesperson"},`,
          "",
          "Your submitted form has been reviewed and rejected by the General Manager.",
          "",
          `Comments: ${comments || "-"}`,
          "",
          "Please correct the job and resubmit for approval.",
          "",
          "Thank you."
        ].join("\n");

    const email = await sendSystemEmail(
      salesEmailResult.recordset.map((row) => String(row.Email || "")),
      action === "Approved" ? "Your Submission Has Been Approved" : `Job ${action} - ${currentJob.JobNumber}`,
      salesEmailBody
    );

    res.json({ message: `Job ${action}`, email });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Approval failed" });
  }
});

const port = Number(process.env.PORT || 5000);

app.listen(port, () => {
  console.log(`Freight Job API running on http://localhost:${port}`);
});
