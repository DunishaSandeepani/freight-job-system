import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  ThemeProvider,
  Typography,
  createTheme
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CancelIcon from "@mui/icons-material/Cancel";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteIcon from "@mui/icons-material/Delete";
import DownloadIcon from "@mui/icons-material/Download";
import EditNoteIcon from "@mui/icons-material/EditNote";
import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import PrintIcon from "@mui/icons-material/Print";
import RefreshIcon from "@mui/icons-material/Refresh";
import SearchIcon from "@mui/icons-material/Search";
import SendIcon from "@mui/icons-material/Send";
import VisibilityIcon from "@mui/icons-material/Visibility";
import { api, clearAccessToken, getAccessToken, setAccessToken } from "./api";
import {
  ApprovalAction,
  AuthUser,
  ChargeForm,
  ChargeRow,
  JobDetailsResponse,
  JobForm,
  JobRow,
  LoginResponse,
  Role,
  Status
} from "./types";
import { calcCharges, emptyCharge, emptyJob, formatDate, money, statusColor } from "./utils";

const theme = createTheme({
  palette: {
    primary: { main: "#0B3D5C" },
    secondary: { main: "#F7941D" },
    background: { default: "#F4F7FB" }
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: "Inter, Arial, sans-serif"
  }
});

const shipmentTypes = ["Sea Import", "Sea Export", "Air Import", "Air Export"];
const modes = ["Sea", "Air", "Courier"];
const directions = ["Import", "Export", "Local"];
const statuses: (Status | "All")[] = ["All", "Submitted", "Approved", "Rejected"];

type WriteResponse = {
  message: string;
  jobId?: number;
  email?: {
    sent: boolean;
    message: string;
    to?: string[];
    subject?: string;
    body?: string;
  };
};

type ChargeFormType = "buyCharges" | "sellCharges" | "otherCharges";

function formFromDetails(details: JobDetailsResponse): JobForm {
  const job = details.job;

  return {
    jobNumber: job.JobNumber,
    jobDate: formatDate(job.JobDate),
    shipmentType: job.ShipmentType,
    mode: job.Mode,
    direction: job.Direction || "Import",
    shipperName: job.ShipperName || "",
    consigneeName: job.ConsigneeName || "",
    billedTo: job.BilledTo || "",
    pol: job.POL || "",
    pod: job.POD || "",
    etd: formatDate(job.ETD) === "-" ? "" : formatDate(job.ETD),
    eta: formatDate(job.ETA) === "-" ? "" : formatDate(job.ETA),
    hblNumber: job.HBLNumber || "",
    vesselName: job.VesselName || "",
    term: job.TermName || "",
    creditPeriod: job.CreditPeriod || "",
    billingCurrency: job.BillingCurrency || "LKR",
    salesPerson: job.SalesPerson || "",
    originAgent: job.OriginAgent || "",
    coLoader: job.CoLoader || "",
    buyCharges: details.buyCharges.map(chargeRowToForm),
    sellCharges: details.sellCharges.map(chargeRowToForm),
    otherCharges: details.otherCharges.map(chargeRowToForm)
  };
}

function chargeRowToForm(charge: ChargeRow): ChargeForm {
  return {
    id: String(charge.Id),
    description: charge.Description,
    rate: Number(charge.Rate || 0),
    quantity: Number(charge.Quantity || 1),
    unit: charge.UnitName || "Per Shipment",
    currency: charge.Currency || "LKR",
    party: charge.PartyName || "",
    remarks: charge.Remarks || ""
  };
}

function chargeHasContent(charge: ChargeForm) {
  return Boolean(
    charge.description.trim() ||
    Number(charge.rate || 0) !== 0 ||
    Number(charge.quantity || 0) !== 1 ||
    charge.party.trim() ||
    charge.remarks.trim()
  );
}

export default function App() {
  const [tab, setTab] = useState(0);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loginName, setLoginName] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "All">("All");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobNumber, setJobNumber] = useState("JOB-2026-0001");
  const [form, setForm] = useState<JobForm>(() => emptyJob("JOB-2026-0001"));
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<JobDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [downloadOptionsOpen, setDownloadOptionsOpen] = useState(false);
  const [approvalJob, setApprovalJob] = useState<JobRow | null>(null);
  const [approvalAction, setApprovalAction] = useState<ApprovalAction>("Approved");
  const [approvalComment, setApprovalComment] = useState("");

  const role = user?.role;
  const isSales = role === "Sales Person";
  const isGm = role === "GM";
  const tabs = isSales
    ? ["Dashboard", editingJobId ? "Edit Job Details" : "Create Job Details", "Job Records"]
    : ["Dashboard", "Pending Approvals", "Job Records"];

  const totalBuy = useMemo(() => calcCharges(form.buyCharges), [form.buyCharges]);
  const totalSell = useMemo(() => calcCharges(form.sellCharges), [form.sellCharges]);
  const totalOther = useMemo(() => form.otherCharges.reduce((sum, c) => sum + Number(c.rate || 0), 0), [form.otherCharges]);
  const grossProfit = totalSell - totalBuy;
  const gpPercentage = totalSell > 0 ? (grossProfit / totalSell) * 100 : 0;

  const dashboard = useMemo(() => {
    const approvedJobs = jobs.filter((j) => j.Status === "Approved");
    return {
      total: jobs.length,
      pending: jobs.filter((j) => j.Status === "Submitted").length,
      approved: approvedJobs.length,
      rejected: jobs.filter((j) => j.Status === "Rejected").length,
      profit: approvedJobs.reduce((sum, j) => sum + Number(j.GrossProfit || 0), 0)
    };
  }, [jobs]);

  useEffect(() => {
    restoreSession();
  }, []);

  useEffect(() => {
    if (!user) return;
    loadJobs();
    if (isSales) loadNextNumber();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const delay = setTimeout(() => loadJobs(), 300);
    return () => clearTimeout(delay);
  }, [search, statusFilter, user]);

  async function restoreSession() {
    if (!getAccessToken()) {
      setAuthChecked(true);
      return;
    }

    try {
      const response = await api.get<{ user: AuthUser }>("/auth/me");
      setUser(response.data.user);
    } catch {
      clearAccessToken();
    } finally {
      setAuthChecked(true);
    }
  }

  async function login() {
    try {
      setLoading(true);
      setError(null);
      const response = await api.post<LoginResponse>("/auth/login", {
        username: loginName,
        password: loginPassword
      });
      setAccessToken(response.data.accessToken);
      setUser(response.data.user);
      setLoginPassword("");
      setMessage(`Signed in as ${response.data.user.displayName}.`);
    } catch (err) {
      setError(errorMessage(err, "Login failed."));
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    clearAccessToken();
    setUser(null);
    setJobs([]);
    setTab(0);
    setEditingJobId(null);
    setSelectedDetails(null);
  }

  async function loadNextNumber() {
    if (!isSales) return null;
    try {
      const response = await api.get<{ jobNumber: string }>("/jobs/next-number");
      const next = response.data.jobNumber;
      setJobNumber(next);
      setForm((prev) => ({ ...prev, jobNumber: next }));
      return next;
    } catch {
      setError("Could not get next job number. Check backend and SQL connection.");
      return null;
    }
  }

  async function loadJobs() {
    try {
      setLoading(true);
      const response = await api.get<JobRow[]>("/jobs", {
        params: { search, status: statusFilter }
      });
      setJobs(response.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load job records."));
    } finally {
      setLoading(false);
    }
  }

  function updateForm<K extends keyof JobForm>(field: K, value: JobForm[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function updateCharge(type: ChargeFormType, id: string, field: keyof ChargeForm, value: string | number) {
    setForm((prev) => ({
      ...prev,
      [type]: prev[type].map((c) => (
        c.id === id
          ? { ...c, [field]: value, ...(type === "otherCharges" ? { quantity: 1 } : {}) }
          : c
      ))
    }));
  }

  function addCharge(type: ChargeFormType) {
    setForm((prev) => ({ ...prev, [type]: [...prev[type], emptyCharge()] }));
  }

  function removeCharge(type: ChargeFormType, id: string) {
    setForm((prev) => {
      const updated = prev[type].filter((c) => c.id !== id);
      return { ...prev, [type]: updated.length ? updated : [emptyCharge()] };
    });
  }

  function validateForm() {
    if (!form.pol.trim()) return "POL is required.";
    if (!form.pod.trim()) return "POD is required.";
    if (!form.shipperName.trim()) return "Shipper is required.";
    if (!form.consigneeName.trim()) return "Consignee is required.";
    if (form.buyCharges.some((c) => !c.description.trim())) return "All BUY charge lines must have a description.";
    if (form.sellCharges.some((c) => !c.description.trim())) return "All SELL charge lines must have a description.";
    if (form.otherCharges.some((c) => chargeHasContent(c) && !c.description.trim())) return "All OTHER charge lines must have a description.";
    return null;
  }

  function buildPayload() {
    return {
      ...form,
      jobNumber,
      customerName: form.consigneeName || form.shipperName || form.billedTo || "Not Provided"
    };
  }

  async function submitJob() {
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setMessage(null);
      const payload = buildPayload();

      if (editingJobId) {
        const response = await api.put<WriteResponse>(`/jobs/${editingJobId}`, payload);
        setMessage(`${form.jobNumber} updated and resubmitted to GM.`);
        showEmailFallback(response.data.email);
      } else {
        const response = await api.post<WriteResponse>("/jobs", payload);
        setMessage(`${jobNumber} submitted to GM successfully.`);
        showEmailFallback(response.data.email);
      }

      cancelEdit();
      const next = await loadNextNumber();
      setForm(emptyJob(next || jobNumber));
      await loadJobs();
      setTab(isSales ? 2 : 0);
    } catch (err) {
      setError(errorMessage(err, "Failed to submit job."));
    } finally {
      setLoading(false);
    }
  }

  function showEmailFallback(email?: WriteResponse["email"]) {
    if (email && !email.sent) {
      if (email.subject && email.body) {
        const subject = encodeURIComponent(email.subject);
        const body = encodeURIComponent(email.body);
        window.location.href = `mailto:?subject=${subject}&body=${body}`;
        setMessage(email.message);
        return;
      }

      setError(email.message);
    }
  }

  async function viewJob(jobId: number) {
    try {
      setDetailsLoading(true);
      const response = await api.get<JobDetailsResponse>(`/jobs/${jobId}`);
      setSelectedDetails(response.data);
    } catch (err) {
      setError(errorMessage(err, "Failed to load job details."));
    } finally {
      setDetailsLoading(false);
    }
  }

  async function downloadApprovedJob(jobId: number) {
    try {
      setDetailsLoading(true);
      const response = await api.get<JobDetailsResponse>(`/jobs/${jobId}`);
      if (response.data.job.Status !== "Approved") {
        setError("Only approved jobs can be downloaded.");
        return;
      }
      setSelectedDetails(response.data);
      setDownloadOptionsOpen(true);
    } catch (err) {
      setError(errorMessage(err, "Failed to download job details."));
    } finally {
      setDetailsLoading(false);
    }
  }

  function downloadReportDocument() {
    const report = document.getElementById("print-area");
    if (!report || !selectedDetails) {
      setError("No response available. Please try again.");
      return;
    }

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${selectedDetails.job.JobNumber}</title>
          <style>${reportDocumentStyles()}</style>
        </head>
        <body>${report.outerHTML}</body>
      </html>
    `;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedDetails.job.JobNumber}-job-details.html`;
    link.click();
    URL.revokeObjectURL(url);
    setDownloadOptionsOpen(false);
  }

  async function startEdit(jobId: number) {
    try {
      setLoading(true);
      const response = await api.get<JobDetailsResponse>(`/jobs/${jobId}`);
      if (response.data.job.Status === "Approved") {
        setError("Approved jobs cannot be edited.");
        return;
      }
      setEditingJobId(jobId);
      setJobNumber(response.data.job.JobNumber);
      setForm(formFromDetails(response.data));
      setTab(1);
    } catch (err) {
      setError(errorMessage(err, "Could not open job for editing."));
    } finally {
      setLoading(false);
    }
  }

  function cancelEdit() {
    setEditingJobId(null);
  }

  function printSelectedJob() {
    setDownloadOptionsOpen(false);
    setTimeout(() => window.print(), 150);
  }

  function openApproval(job: JobRow, action: ApprovalAction) {
    setApprovalJob(job);
    setApprovalAction(action);
    setApprovalComment("");
  }

  async function confirmApproval() {
    if (!approvalJob) return;

    try {
      setLoading(true);
      const response = await api.put<WriteResponse>(`/jobs/${approvalJob.Id}/approval`, {
        action: approvalAction,
        comments: approvalComment
      });

      setMessage(`${approvalJob.JobNumber} ${approvalAction}.`);
      showEmailFallback(response.data.email);
      setApprovalJob(null);
      setApprovalComment("");
      await loadJobs();
    } catch (err) {
      setError(errorMessage(err, "Approval failed."));
    } finally {
      setLoading(false);
    }
  }

  if (!authChecked) {
    return (
      <ThemeProvider theme={theme}>
        <Centered>
          <CircularProgress />
        </Centered>
      </ThemeProvider>
    );
  }

  if (!user) {
    return (
      <ThemeProvider theme={theme}>
        <Centered>
          <Card sx={{ width: "min(440px, 100%)" }}>
            <CardContent>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <LocalShippingIcon color="primary" fontSize="large" />
                  <Box>
                    <Typography variant="h5" fontWeight={900}>Freight Job Approval</Typography>
                    <Typography color="text.secondary">Sign in with your assigned Sales or GM account.</Typography>
                  </Box>
                </Stack>
                {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
                <TextField label="Display name" value={loginName} onChange={(e) => setLoginName(e.target.value)} autoFocus />
                <TextField
                  label="Password"
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") login();
                  }}
                />
                <Button variant="contained" startIcon={<LoginIcon />} onClick={login} disabled={loading}>
                  Sign In
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Centered>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <AppBar position="static" elevation={0} className="no-print">
        <Container maxWidth="xl">
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ xs: "stretch", md: "center" }} justifyContent="space-between" sx={{ py: 1.5 }}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <LocalShippingIcon fontSize="large" />
              <Box>
                <Typography variant="h6" fontWeight={800}>Freight Job Details Approval System</Typography>
                <Typography variant="caption">{user.displayName} | {user.role}</Typography>
              </Box>
            </Stack>
            <Button color="inherit" startIcon={<LogoutIcon />} onClick={logout}>Sign Out</Button>
          </Stack>
        </Container>
      </AppBar>

      <Container maxWidth="xl" sx={{ py: 3 }}>
        {message && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMessage(null)}>{message}</Alert>}
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

        <Paper sx={{ mb: 3 }} className="no-print">
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable">
            {tabs.map((label) => <Tab key={label} label={label} />)}
          </Tabs>
        </Paper>

        {loading && (
          <Stack alignItems="center" sx={{ my: 2 }}>
            <CircularProgress size={28} />
          </Stack>
        )}

        {tab === 0 && (
          <Stack spacing={2}>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 2 }}>
              <DashboardCard title="Total Jobs" value={dashboard.total} />
              <DashboardCard title="Pending GM" value={dashboard.pending} color="warning" />
              <DashboardCard title="Approved" value={dashboard.approved} color="success" />
              <DashboardCard title="Rejected" value={dashboard.rejected} color="error" />
              <DashboardCard title="Approved GP" value={money(dashboard.profit)} color="success" />
            </Box>

            <Card>
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="h6" fontWeight={800}>Recent Jobs</Typography>
                  <Button startIcon={<RefreshIcon />} onClick={loadJobs}>Refresh</Button>
                </Stack>
                <JobTable jobs={jobs.slice(0, 8)} role={user.role} onView={viewJob} onApprove={openApproval} onEdit={startEdit} onDownload={downloadApprovedJob} />
              </CardContent>
            </Card>
          </Stack>
        )}

        {isSales && tab === 1 && (
          <Card>
            <CardContent>
              <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 1 }}>
                <Box>
                  <Typography variant="h5" fontWeight={900}>{editingJobId ? "Edit Freight Job Details" : "Create Freight Job Details"}</Typography>
                  <Typography color="text.secondary">Sales can submit, correct mistakes, and resubmit rejected entries.</Typography>
                </Box>
                <Chip label={`Job No: ${jobNumber}`} color="primary" />
              </Stack>

              <Divider sx={{ my: 2 }} />

              <Section title="1. Job Header" />
              <FieldGrid>
                <TextField label="Job Number" value={jobNumber} disabled />
                <TextField type="date" label="Job Date" InputLabelProps={{ shrink: true }} value={form.jobDate} onChange={(e) => updateForm("jobDate", e.target.value)} />
                <TextField select label="Shipment Type" value={form.shipmentType} onChange={(e) => updateForm("shipmentType", e.target.value)}>
                  {shipmentTypes.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
                <TextField select label="Mode" value={form.mode} onChange={(e) => updateForm("mode", e.target.value)}>
                  {modes.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
                <TextField select label="Direction" value={form.direction} onChange={(e) => updateForm("direction", e.target.value)}>
                  {directions.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
                <TextField label="Billing Currency" value={form.billingCurrency} onChange={(e) => updateForm("billingCurrency", e.target.value)} />
              </FieldGrid>

              <Section title="2. Parties" />
              <FieldGrid>
                <TextField required label="Shipper" value={form.shipperName} onChange={(e) => updateForm("shipperName", e.target.value)} />
                <TextField required label="Consignee" value={form.consigneeName} onChange={(e) => updateForm("consigneeName", e.target.value)} />
                <TextField label="Billed To" value={form.billedTo} onChange={(e) => updateForm("billedTo", e.target.value)} />
                <TextField label="Sales Person" value={form.salesPerson} onChange={(e) => updateForm("salesPerson", e.target.value)} />
                <TextField label="Origin Agent" value={form.originAgent} onChange={(e) => updateForm("originAgent", e.target.value)} />
                <TextField label="Co-loader" value={form.coLoader} onChange={(e) => updateForm("coLoader", e.target.value)} />
              </FieldGrid>

              <Section title="3. Shipment Details" />
              <FieldGrid>
                <TextField required label="POL" value={form.pol} onChange={(e) => updateForm("pol", e.target.value)} />
                <TextField required label="POD" value={form.pod} onChange={(e) => updateForm("pod", e.target.value)} />
                <TextField type="date" label="ETD" InputLabelProps={{ shrink: true }} value={form.etd} onChange={(e) => updateForm("etd", e.target.value)} />
                <TextField type="date" label="ETA" InputLabelProps={{ shrink: true }} value={form.eta} onChange={(e) => updateForm("eta", e.target.value)} />
                <TextField label="HBL" value={form.hblNumber} onChange={(e) => updateForm("hblNumber", e.target.value)} />
                <TextField label="Vessel" value={form.vesselName} onChange={(e) => updateForm("vesselName", e.target.value)} />
                <TextField label="Term / Incoterm" value={form.term} onChange={(e) => updateForm("term", e.target.value)} />
                <TextField label="Credit Period" value={form.creditPeriod} onChange={(e) => updateForm("creditPeriod", e.target.value)} />
              </FieldGrid>

              <Section title="4. Buy Charges" />
              <ChargeEditor charges={form.buyCharges} type="buyCharges" partyLabel="Vendor / Supplier" onAdd={addCharge} onRemove={removeCharge} onChange={updateCharge} />

              <Section title="5. Sell Charges" />
              <ChargeEditor charges={form.sellCharges} type="sellCharges" partyLabel="Billing Status / Customer" onAdd={addCharge} onRemove={removeCharge} onChange={updateCharge} />

              <Section title="6. Other Charges" />
              <OtherChargeEditor charges={form.otherCharges} onAdd={addCharge} onRemove={removeCharge} onChange={updateCharge} />

              <Section title="7. Profit Summary" />
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 2 }}>
                <SummaryBox label="Total Buy" value={`${money(totalBuy)} ${form.billingCurrency}`} />
                <SummaryBox label="Total Sell" value={`${money(totalSell)} ${form.billingCurrency}`} />
                <SummaryBox label="Total Other" value={`${money(totalOther)} ${form.billingCurrency}`} />
                <SummaryBox label="Gross Profit" value={`${money(grossProfit)} ${form.billingCurrency}`} />
                <SummaryBox label="GP %" value={`${gpPercentage.toFixed(2)}%`} />
              </Box>

              <Stack direction="row" justifyContent="flex-end" spacing={2} sx={{ mt: 3 }}>
                <Button variant="outlined" onClick={() => {
                  cancelEdit();
                  setForm(emptyJob(jobNumber));
                }}>
                  Clear
                </Button>
                <Button variant="contained" startIcon={<SendIcon />} onClick={submitJob} disabled={loading}>
                  {editingJobId ? "Resubmit to GM" : "Submit to GM"}
                </Button>
              </Stack>
            </CardContent>
          </Card>
        )}

        {isGm && tab === 1 && (
          <Card>
            <CardContent>
              <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
                <Box>
                  <Typography variant="h5" fontWeight={900}>Pending Approvals</Typography>
                  <Typography color="text.secondary">Review submitted jobs and approve or reject them.</Typography>
                </Box>
                <Button startIcon={<RefreshIcon />} onClick={loadJobs}>Refresh</Button>
              </Stack>
              <JobTable jobs={jobs.filter((j) => j.Status === "Submitted")} role={user.role} onView={viewJob} onApprove={openApproval} onEdit={startEdit} onDownload={downloadApprovedJob} />
            </CardContent>
          </Card>
        )}

        {((isSales && tab === 2) || (isGm && tab === 2)) && (
          <Card>
            <CardContent>
              <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
                <Box>
                  <Typography variant="h5" fontWeight={900}>Job Records</Typography>
                  <Typography color="text.secondary">Records are filtered by your authenticated role.</Typography>
                </Box>
              </Stack>

              <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mb: 2 }}>
                <TextField fullWidth label="Search records" value={search} onChange={(e) => setSearch(e.target.value)} InputProps={{ startAdornment: <SearchIcon sx={{ mr: 1, color: "text.secondary" }} /> }} />
                <TextField select label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as Status | "All")} sx={{ minWidth: 240 }}>
                  {statuses.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
              </Stack>

              <JobTable jobs={jobs} role={user.role} onView={viewJob} onApprove={openApproval} onEdit={startEdit} onDownload={downloadApprovedJob} />
            </CardContent>
          </Card>
        )}
      </Container>

      <Dialog open={Boolean(selectedDetails)} onClose={() => setSelectedDetails(null)} fullWidth maxWidth="lg">
        <DialogTitle className="no-print">Job Details</DialogTitle>
        <DialogContent>
          {detailsLoading && <CircularProgress />}
          {selectedDetails && <JobDetailsView details={selectedDetails} />}
        </DialogContent>
        <DialogActions className="no-print">
          {selectedDetails?.job.Status === "Approved" && isSales && (
            <Button startIcon={<DownloadIcon />} onClick={() => setDownloadOptionsOpen(true)}>Download Options</Button>
          )}
          <Button onClick={() => setSelectedDetails(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={downloadOptionsOpen} onClose={() => setDownloadOptionsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Download Options</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Button variant="contained" startIcon={<DownloadIcon />} onClick={downloadReportDocument}>
              Download document
            </Button>
            <Button variant="outlined" startIcon={<PrintIcon />} onClick={printSelectedJob}>
              Print
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDownloadOptionsOpen(false)}>Cancel</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(approvalJob)} onClose={() => setApprovalJob(null)} fullWidth maxWidth="sm">
        <DialogTitle>GM Decision - {approvalAction}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity={approvalAction === "Approved" ? "success" : "error"}>
              Job: <b>{approvalJob?.JobNumber}</b> | Customer: <b>{approvalJob?.CustomerName}</b>
            </Alert>
            <TextField multiline minRows={4} label="GM Comments" value={approvalComment} onChange={(e) => setApprovalComment(e.target.value)} fullWidth />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setApprovalJob(null)}>Cancel</Button>
          <Button variant="contained" onClick={confirmApproval} disabled={loading}>Confirm {approvalAction}</Button>
        </DialogActions>
      </Dialog>
    </ThemeProvider>
  );
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function reportDocumentStyles() {
  return `
    body { margin: 24px; font-family: Arial, sans-serif; color: #111827; }
    .job-report { max-width: 850px; margin: 0 auto; background: #fff; }
    .report-title { font-size: 28px; font-weight: 900; margin: 0 0 18px; }
    .report-section { font-weight: 900; margin: 18px 0 8px; }
    .report-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; table-layout: fixed; }
    .report-table th, .report-table td { border: 1px solid #111827; padding: 9px 10px; vertical-align: top; font-size: 14px; line-height: 1.35; }
    .report-table th { width: 18%; background: #f3f4f6; text-align: left; font-weight: 900; }
    .report-table td { font-weight: 700; }
    .charge-report-table td { width: 16.66%; }
    .report-footer { margin-top: 18px; }
  `;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "background.default", p: 2 }}>
      {children}
    </Box>
  );
}

function DashboardCard({ title, value, color = "primary" }: { title: string; value: string | number; color?: "primary" | "secondary" | "success" | "warning" | "error" | "info" }) {
  return (
    <Card>
      <CardContent>
        <Chip label={title} color={color} size="small" sx={{ mb: 1.5 }} />
        <Typography variant="h5" fontWeight={900}>{value}</Typography>
      </CardContent>
    </Card>
  );
}

function Section({ title }: { title: string }) {
  return <Typography variant="h6" fontWeight={900} sx={{ mt: 3, mb: 1.5 }}>{title}</Typography>;
}

function FieldGrid({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 2 }}>
      {children}
    </Box>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  return (
    <Paper sx={{ p: 2, bgcolor: "#fff" }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="h6" fontWeight={900}>{value}</Typography>
    </Paper>
  );
}

function ChargeEditor({
  charges,
  type,
  partyLabel,
  onAdd,
  onRemove,
  onChange
}: {
  charges: ChargeForm[];
  type: ChargeFormType;
  partyLabel: string;
  onAdd: (type: ChargeFormType) => void;
  onRemove: (type: ChargeFormType, id: string) => void;
  onChange: (type: ChargeFormType, id: string, field: keyof ChargeForm, value: string | number) => void;
}) {
  return (
    <Stack spacing={1.5}>
      {charges.map((charge) => {
        const total = Number(charge.rate || 0) * Number(charge.quantity || 0);
        return (
          <Paper key={charge.id} sx={{ p: 2 }}>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(280px, 3fr) 1fr 1fr 1fr 1fr 1.5fr auto auto" }, gap: 1.5, alignItems: "start" }}>
              <TextField
                size="small"
                label="Description"
                value={charge.description}
                onChange={(e) => onChange(type, charge.id, "description", e.target.value)}
                multiline
                minRows={3}
              />
              <TextField size="small" label="Rate" inputMode="decimal" value={charge.rate} onChange={(e) => onChange(type, charge.id, "rate", Number(e.target.value))} />
              <TextField size="small" label="Qty" inputMode="decimal" value={charge.quantity} onChange={(e) => onChange(type, charge.id, "quantity", Number(e.target.value))} />
              <TextField size="small" label="Unit" value={charge.unit} onChange={(e) => onChange(type, charge.id, "unit", e.target.value)} />
              <TextField size="small" label="Currency" value={charge.currency} onChange={(e) => onChange(type, charge.id, "currency", e.target.value)} />
              <TextField size="small" label={partyLabel} value={charge.party} onChange={(e) => onChange(type, charge.id, "party", e.target.value)} />
              <Typography fontWeight={900}>{money(total)}</Typography>
              <IconButton color="error" onClick={() => onRemove(type, charge.id)}>
                <DeleteIcon />
              </IconButton>
            </Box>
          </Paper>
        );
      })}
      <Box>
        <Button startIcon={<AddIcon />} onClick={() => onAdd(type)}>Add charge line</Button>
      </Box>
    </Stack>
  );
}

function OtherChargeEditor({
  charges,
  onAdd,
  onRemove,
  onChange
}: {
  charges: ChargeForm[];
  onAdd: (type: ChargeFormType) => void;
  onRemove: (type: ChargeFormType, id: string) => void;
  onChange: (type: ChargeFormType, id: string, field: keyof ChargeForm, value: string | number) => void;
}) {
  return (
    <Stack spacing={1.5}>
      {charges.map((charge) => (
        <Paper key={charge.id} sx={{ p: 2 }}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "2fr 1fr auto" }, gap: 1.5, alignItems: "center" }}>
            <TextField size="small" label="Description" value={charge.description} onChange={(e) => onChange("otherCharges", charge.id, "description", e.target.value)} />
            <TextField size="small" label="Total Amount" inputMode="decimal" value={charge.rate} onChange={(e) => onChange("otherCharges", charge.id, "rate", Number(e.target.value))} />
            <IconButton color="error" onClick={() => onRemove("otherCharges", charge.id)}>
              <DeleteIcon />
            </IconButton>
          </Box>
        </Paper>
      ))}
      <Box>
        <Button startIcon={<AddIcon />} onClick={() => onAdd("otherCharges")}>Add other charge</Button>
      </Box>
    </Stack>
  );
}

function JobTable({
  jobs,
  role,
  onView,
  onApprove,
  onEdit,
  onDownload
}: {
  jobs: JobRow[];
  role: Role;
  onView: (jobId: number) => void;
  onApprove: (job: JobRow, action: ApprovalAction) => void;
  onEdit: (jobId: number) => void;
  onDownload: (jobId: number) => void;
}) {
  if (jobs.length === 0) {
    return <Alert severity="info">No records found.</Alert>;
  }

  return (
    <Box sx={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ padding: 10, textAlign: "left" }}>Job No</th>
            <th style={{ padding: 10, textAlign: "left" }}>Customer</th>
            <th style={{ padding: 10, textAlign: "left" }}>Shipment</th>
            <th style={{ padding: 10, textAlign: "left" }}>POL / POD</th>
            <th style={{ padding: 10, textAlign: "left" }}>ETA</th>
            <th style={{ padding: 10, textAlign: "right" }}>GP</th>
            <th style={{ padding: 10, textAlign: "left" }}>Status</th>
            <th style={{ padding: 10, textAlign: "left" }}>Action</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.Id}>
              <td style={{ padding: 10, fontWeight: 800 }}>{job.JobNumber}</td>
              <td style={{ padding: 10 }}>{job.CustomerName}</td>
              <td style={{ padding: 10 }}>{job.ShipmentType}</td>
              <td style={{ padding: 10 }}>{job.POL || "-"} / {job.POD || "-"}</td>
              <td style={{ padding: 10 }}>{formatDate(job.ETA)}</td>
              <td style={{ padding: 10, textAlign: "right", fontWeight: 800 }}>{money(job.GrossProfit)}</td>
              <td style={{ padding: 10 }}><Chip size="small" label={job.Status} color={statusColor(job.Status)} /></td>
              <td style={{ padding: 10 }}>
                <Stack direction="row" spacing={0.5}>
                  <IconButton size="small" onClick={() => onView(job.Id)} title="View">
                    <VisibilityIcon fontSize="small" />
                  </IconButton>
                  {role === "Sales Person" && job.Status !== "Approved" && (
                    <IconButton size="small" color="info" onClick={() => onEdit(job.Id)} title="Edit">
                      <EditNoteIcon fontSize="small" />
                    </IconButton>
                  )}
                  {role === "Sales Person" && job.Status === "Approved" && (
                    <IconButton size="small" color="success" onClick={() => onDownload(job.Id)} title="Download">
                      <DownloadIcon fontSize="small" />
                    </IconButton>
                  )}
                  {role === "GM" && job.Status === "Submitted" && (
                    <>
                      <IconButton size="small" color="success" onClick={() => onApprove(job, "Approved")} title="Approve">
                        <CheckCircleIcon fontSize="small" />
                      </IconButton>
                      <IconButton size="small" color="error" onClick={() => onApprove(job, "Rejected")} title="Reject">
                        <CancelIcon fontSize="small" />
                      </IconButton>
                    </>
                  )}
                </Stack>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Box>
  );
}

function JobDetailsView({ details }: { details: JobDetailsResponse }) {
  const job = details.job;

  return (
    <Box id="print-area" className="job-report">
      <Typography variant="h4" className="report-title">JOB DETAILS</Typography>

      <table className="report-table">
        <tbody>
          <ReportRow label="SHIPMENT" value={job.ShipmentType} />
          <ReportRow label="ETD" value={formatDate(job.ETD)} rightLabel="ETA" rightValue={formatDate(job.ETA)} />
          <ReportRow label="POL" value={job.POL} rightLabel="POD" rightValue={job.POD} />
          <ReportRow label="HBL" value={job.HBLNumber} />
          <ReportRow label="TERM" value={job.TermName} rightLabel="VESSEL" rightValue={job.VesselName} />
          <ReportRow label="CREDIT PERIOD" value={job.CreditPeriod} />
          <ReportRow label="SHIPPER" value={job.ShipperName} />
          <ReportRow label="CONSIGNEE" value={job.ConsigneeName} />
          <ReportRow label="BILLED TO" value={`${job.BilledTo || "-"} ${job.BillingCurrency || ""}`.trim()} />
        </tbody>
      </table>

      <Typography className="report-section">BUY</Typography>
      <ReportChargeTable charges={details.buyCharges} />

      <Typography className="report-section">SELL</Typography>
      <ReportChargeTable charges={details.sellCharges} />

      <Typography className="report-section">OTHER CHARGES</Typography>
      <ReportOtherChargeTable charges={details.otherCharges} />

      <table className="report-table report-footer">
        <tbody>
          <ReportRow label="ORIGIN AGENT" value={job.OriginAgent} />
          <ReportRow label="CO-LOADER" value={job.CoLoader} />
          <ReportRow label="APPROVED BY" value={job.ApprovedBy} />
          <ReportRow label="SALES PERSON" value={job.SalesPerson} />
        </tbody>
      </table>
    </Box>
  );
}

function ReportRow({
  label,
  value,
  rightLabel,
  rightValue
}: {
  label: string;
  value?: string | number | null;
  rightLabel?: string;
  rightValue?: string | number | null;
}) {
  return (
    <tr>
      <th>{label}</th>
      <td>{value || "-"}</td>
      {rightLabel ? (
        <>
          <th>{rightLabel}</th>
          <td>{rightValue || "-"}</td>
        </>
      ) : (
        <td colSpan={2} />
      )}
    </tr>
  );
}

function ReportChargeTable({ charges }: { charges: ChargeRow[] }) {
  if (charges.length === 0) {
    return (
      <table className="report-table">
        <tbody>
          <tr>
            <td>No charges</td>
          </tr>
        </tbody>
      </table>
    );
  }

  return (
    <table className="report-table charge-report-table">
      <tbody>
        {charges.map((c) => (
          <tr key={c.Id}>
            <td>{c.Description}</td>
            <td>{money(c.Rate)}</td>
            <td>PER {c.UnitName || "-"}</td>
            <td>{c.PartyName || "-"}</td>
            <td>{money(c.Total)}</td>
            <td>{c.Currency || "-"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReportOtherChargeTable({ charges }: { charges: ChargeRow[] }) {
  if (charges.length === 0) {
    return (
      <table className="report-table">
        <tbody>
          <tr>
            <td>No charges</td>
          </tr>
        </tbody>
      </table>
    );
  }

  return (
    <table className="report-table">
      <tbody>
        {charges.map((c) => (
          <tr key={c.Id}>
            <td>{c.Description}</td>
            <td>{money(c.Total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
