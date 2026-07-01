# Freight Job Details Approval System

A simple paperless system for a freight forwarding/logistics company.

## What this system does

- Create freight job details online
- Add BUY charges and SELL charges
- Auto calculate total BUY, total SELL, gross profit and GP %
- Submit job to GM for approval
- GM can approve or reject
- Search and review old records
- Print / Save as PDF from browser
- Uses Microsoft SQL Server as the database
- Uses Outlook `mailto:` for first-stage email notification

## System structure

```text
frontend  = React + TypeScript + MUI
backend   = Node.js + Express + TypeScript + mssql
sql       = SQL Server database creation script
```

## Quick run from project root

Install all packages:

```bash
npm run install:all
```

Run backend and frontend together:

```bash
npm run dev
```

Open:

```text
Frontend: http://localhost:5173
Backend health: http://localhost:5000/api/health
```

You can also run them separately:

```bash
npm run dev:backend
npm run dev:frontend
```

## Authentication

The app now uses JWT access-token authentication. There is no user registration screen.

Create users through either setup API route:

```text
POST http://localhost:5000/api/users
POST http://localhost:5000/api/admin/users
```

Headers:

```text
Content-Type: application/json
```

JSON body:

```json
{
  "name": "mewan",
  "email": "mewan@smtcmb.com",
  "password": "mew@49speed",
  "role": "Sales Person"
}
```

Optional fields:

```json
{
  "username": "mewan",
  "displayName": "mewan"
}
```

If `username` is omitted, the backend uses `name` / `displayName` as the login username. Email is only stored as the user's email address.

```bash
curl -X POST http://localhost:5000/api/users \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"mewan\",\"email\":\"mewan@smtcmb.com\",\"password\":\"mew@49speed\",\"role\":\"Sales Person\"}"
```

Allowed roles are:

```text
Sales Person
GM
```

Set a strong production value in `backend/.env` for `JWT_SECRET`.

## Email setup

Configure SMTP in `backend/.env` with the mailbox that should send GM and salesperson notifications:

```env
SYSTEM_EMAIL=your.company.mailbox@example.com
SYSTEM_EMAIL_NAME=Speedmark CIMS
SMTP_HOST=your.smtp.server
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your.company.mailbox@example.com
SMTP_PASSWORD=your-smtp-password
```

If SMTP is not configured or email fails, the job action still completes and the UI opens the user's email app with the recipient, subject, and body filled in.

## Step 1 - Create the database

Open Microsoft SQL Server Management Studio (SSMS), click **New Query**, open:

```text
sql/01-create-database.sql
```

Run the script.

This creates a new database called:

```text
FreightJobApproval
```

Do not run this inside your existing accounting/freight databases.

## Step 2 - Configure backend database connection

Go to backend folder:

```bash
cd backend
```

Copy `.env.example` to `.env` and edit your SQL details:

```env
PORT=5000
DB_USER=FreightJobAppUser
DB_PASSWORD=YourStrongPassword123!
DB_SERVER=localhost
DB_DATABASE=FreightJobApproval
DB_PORT=1433
DB_INSTANCE=
DB_ENCRYPT=false
DB_TRUST_CERT=true
```

If your SQL Server is a named instance, example `SQLEXPRESS`, use:

```env
DB_SERVER=localhost
DB_INSTANCE=SQLEXPRESS
```

and keep `DB_PORT` empty or ignored.

For easiest setup, ask IT to create a SQL login for this application. Windows Authentication needs additional driver setup, so SQL login is simpler for first version.

## Step 3 - Run backend

```bash
cd backend
npm install
npm run dev
```

Test this in browser:

```text
http://localhost:5000/api/health
```

You should see:

```json
{"status":"OK","message":"Freight Job API is running"}
```

## Step 4 - Run frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the Vite local URL shown in terminal, usually:

```text
http://localhost:5173
```

## Step 5 - User roles

Sign in with a user created through the admin API.

- Sales Person: create, submit, edit/resubmit rejected jobs, and download approved jobs
- GM: review submitted jobs and approve or reject

## Outlook note

This first version opens Outlook using `mailto:`. The official approval is saved in SQL Server. Outlook is only a notification tool.

For production, replace `mailto:` with Microsoft Graph API email sending from the backend.

## Production improvements recommended

- Microsoft 365 login
- Microsoft Graph Outlook email
- Attachments upload
- Audit log
- Backup schedule
- HTTPS deployment
- Server hosting inside company network or cloud
