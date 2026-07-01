export type Role = "Sales Person" | "GM";

export type Status =
  | "Draft"
  | "Submitted"
  | "Approved"
  | "Rejected"
  | "Cancelled";

export type ApprovalAction = "Approved" | "Rejected";

export type AuthUser = {
  id: number;
  displayName: string;
  email: string | null;
  role: Role;
};

export type LoginResponse = {
  accessToken: string;
  user: AuthUser;
  systemEmail: string;
};

export type CreateUserRequest = {
  username?: string;
  name?: string;
  displayName?: string;
  email: string;
  password: string;
  role: Role;
};

export type CreatedUser = {
  Id: number;
  Username: string | null;
  DisplayName: string;
  Email: string | null;
  RoleName: Role;
};

export type CreateUserResponse = {
  user: CreatedUser;
};

export type ChargeForm = {
  id: string;
  description: string;
  rate: number;
  quantity: number;
  unit: string;
  currency: string;
  party: string;
  remarks: string;
};

export type JobForm = {
  jobNumber: string;
  jobDate: string;
  shipmentType: string;
  mode: string;
  direction: string;

  shipperName: string;
  consigneeName: string;
  billedTo: string;

  pol: string;
  pod: string;
  etd: string;
  eta: string;

  hblNumber: string;
  vesselName: string;

  term: string;
  creditPeriod: string;

  billingCurrency: string;
  salesPerson: string;
  originAgent: string;
  coLoader: string;

  buyCharges: ChargeForm[];
  sellCharges: ChargeForm[];
  otherCharges: ChargeForm[];
};

export type JobRow = {
  Id: number;
  JobNumber: string;
  JobDate: string;
  ShipmentType: string;
  Mode: string;
  Direction?: string;
  Status: Status;

  CustomerName: string;
  ShipperName?: string;
  ConsigneeName?: string;
  BilledTo?: string;
  POL?: string;
  POD?: string;
  ETD?: string;
  ETA?: string;
  HBLNumber?: string;
  VesselName?: string;
  TermName?: string;
  CreditPeriod?: string;
  BillingCurrency?: string;
  SalesPerson?: string;
  OriginAgent?: string;
  CoLoader?: string;

  TotalBuy: number;
  TotalSell: number;
  GrossProfit: number;
  GrossProfitPercentage: number;
  SubmittedBy?: string;
  SubmittedAt?: string;
  ApprovedBy?: string;
  ApprovedAt?: string;
  GMComments?: string;
  CreatedAt: string;
  UpdatedAt: string;
};

export type ChargeRow = {
  Id: number;
  JobRequestId: number;
  ChargeType: "BUY" | "SELL" | "OTHER";
  Description: string;
  Rate: number;
  Quantity: number;
  UnitName?: string;
  Currency?: string;
  Total: number;
  PartyName?: string;
  Remarks?: string;
};

export type ApprovalHistoryRow = {
  Id: number;
  JobRequestId: number;
  ActionName: string;
  PreviousStatus?: Status;
  NewStatus: Status;
  Comments?: string;
  ActionBy: string;
  ActionAt: string;
};

export type JobDetailsResponse = {
  job: JobRow;
  buyCharges: ChargeRow[];
  sellCharges: ChargeRow[];
  otherCharges: ChargeRow[];
  history: ApprovalHistoryRow[];
};
