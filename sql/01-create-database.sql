IF DB_ID('FreightJobApproval') IS NULL
BEGIN
    CREATE DATABASE FreightJobApproval;
END
GO

USE FreightJobApproval;
GO

IF OBJECT_ID('dbo.AppUsers', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.AppUsers (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Username NVARCHAR(100) NULL,
        DisplayName NVARCHAR(150) NOT NULL,
        Email NVARCHAR(200) NULL,
        RoleName NVARCHAR(50) NOT NULL,
        PasswordHash NVARCHAR(255) NULL,
        IsActive BIT NOT NULL DEFAULT 1,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'UX_AppUsers_Username' AND object_id = OBJECT_ID('dbo.AppUsers')
)
BEGIN
    CREATE UNIQUE INDEX UX_AppUsers_Username ON dbo.AppUsers(Username) WHERE Username IS NOT NULL;
END
GO

IF OBJECT_ID('dbo.JobRequests', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.JobRequests (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        JobNumber NVARCHAR(50) NOT NULL UNIQUE,
        JobDate DATE NOT NULL,
        ShipmentType NVARCHAR(100) NOT NULL,
        Mode NVARCHAR(50) NOT NULL,
        Direction NVARCHAR(50) NULL,
        Status NVARCHAR(50) NOT NULL DEFAULT 'Draft',

        CustomerName NVARCHAR(200) NOT NULL,
        ShipperName NVARCHAR(200) NULL,
        ConsigneeName NVARCHAR(200) NULL,
        BilledTo NVARCHAR(200) NULL,

        POL NVARCHAR(100) NULL,
        POD NVARCHAR(100) NULL,
        ETD DATE NULL,
        ETA DATE NULL,

        HBLNumber NVARCHAR(100) NULL,
        VesselName NVARCHAR(100) NULL,

        TermName NVARCHAR(100) NULL,
        CreditPeriod NVARCHAR(100) NULL,

        BillingCurrency NVARCHAR(20) NULL,
        SalesPerson NVARCHAR(100) NULL,
        OriginAgent NVARCHAR(200) NULL,
        CoLoader NVARCHAR(200) NULL,

        TotalBuy DECIMAL(18,2) NOT NULL DEFAULT 0,
        TotalSell DECIMAL(18,2) NOT NULL DEFAULT 0,
        GrossProfit DECIMAL(18,2) NOT NULL DEFAULT 0,
        GrossProfitPercentage DECIMAL(18,2) NOT NULL DEFAULT 0,

        SubmittedBy NVARCHAR(100) NULL,
        SubmittedByUserId INT NULL,
        SubmittedAt DATETIME2 NULL,
        ApprovedBy NVARCHAR(100) NULL,
        ApprovedAt DATETIME2 NULL,
        GMComments NVARCHAR(MAX) NULL,

        CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
        UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
    );
END
GO

IF OBJECT_ID('dbo.JobCharges', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.JobCharges (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        JobRequestId INT NOT NULL,
        ChargeType NVARCHAR(20) NOT NULL,
        Description NVARCHAR(200) NOT NULL,
        Rate DECIMAL(18,2) NOT NULL DEFAULT 0,
        Quantity DECIMAL(18,2) NOT NULL DEFAULT 1,
        UnitName NVARCHAR(100) NULL,
        Currency NVARCHAR(20) NULL,
        Total DECIMAL(18,2) NOT NULL DEFAULT 0,
        PartyName NVARCHAR(200) NULL,
        Remarks NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),

        CONSTRAINT FK_JobCharges_JobRequests
        FOREIGN KEY (JobRequestId) REFERENCES dbo.JobRequests(Id)
        ON DELETE CASCADE
    );
END
GO

IF OBJECT_ID('dbo.ApprovalHistory', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ApprovalHistory (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        JobRequestId INT NOT NULL,
        ActionName NVARCHAR(100) NOT NULL,
        PreviousStatus NVARCHAR(50) NULL,
        NewStatus NVARCHAR(50) NOT NULL,
        Comments NVARCHAR(MAX) NULL,
        ActionBy NVARCHAR(100) NOT NULL,
        ActionAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),

        CONSTRAINT FK_ApprovalHistory_JobRequests
        FOREIGN KEY (JobRequestId) REFERENCES dbo.JobRequests(Id)
        ON DELETE CASCADE
    );
END
GO
