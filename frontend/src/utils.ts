import { ChargeForm, JobForm, Status } from "./types";

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function money(value: number | string | undefined | null) {
  const numberValue = Number(value || 0);
  return numberValue.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function emptyCharge(): ChargeForm {
  return {
    id: crypto.randomUUID(),
    description: "",
    rate: 0,
    quantity: 1,
    unit: "Per Shipment",
    currency: "LKR",
    party: "",
    remarks: ""
  };
}

export function emptyJob(jobNumber: string): JobForm {
  return {
    jobNumber,
    jobDate: today(),
    shipmentType: "Sea Import",
    mode: "Sea",
    direction: "Import",

    shipperName: "",
    consigneeName: "",
    billedTo: "",

    pol: "",
    pod: "",
    etd: "",
    eta: "",

    hblNumber: "",
    vesselName: "",

    term: "FOB",
    creditPeriod: "",

    billingCurrency: "LKR",
    salesPerson: "",
    originAgent: "",
    coLoader: "",

    buyCharges: [emptyCharge()],
    sellCharges: [emptyCharge()],
    otherCharges: [emptyCharge()]
  };
}

export function calcCharges(charges: ChargeForm[]) {
  return charges.reduce((sum, c) => sum + Number(c.rate || 0) * Number(c.quantity || 0), 0);
}

export function statusColor(status: Status): "success" | "error" | "warning" | "info" | "default" {
  if (status === "Approved") return "success";
  if (status === "Rejected") return "error";
  if (status === "Submitted") return "warning";
  return "default";
}

export function formatDate(value?: string) {
  if (!value) return "-";
  return String(value).slice(0, 10);
}
