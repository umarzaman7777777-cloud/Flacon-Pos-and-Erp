import { AppState } from '../types';
import { triggerUniversalDownload } from './universalDownloader';

/**
 * Escapes a string for ANSI SQL INSERT statements.
 */
function sqlEscape(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return isNaN(val) ? '0' : String(val);
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  const str = String(val).replace(/'/g, "''");
  return `'${str}'`;
}

export interface SQLTableSummary {
  tableName: string;
  rowCount: number;
  columns: { name: string; type: string }[];
  sampleSQL: string;
}

/**
 * Generates an ANSI-standard SQL schema and data dump file for the Falcon Rod Maker ERP.
 * Compatible with SQLite, PostgreSQL, MySQL, MariaDB, and Supabase.
 */
export function generateSQLDump(appState: AppState, userEmail?: string, projectId?: string, databaseId?: string): string {
  const timestamp = new Date().toISOString();
  const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  let sql = `-- =====================================================================\n`;
  sql += `-- Falcon Rod Maker ERP & POS — Relational SQL Database Dump\n`;
  sql += `-- Generated: ${timestamp} (${dateStr})\n`;
  sql += `-- Target Cloud Project: ${projectId || 'gen-lang-client-0360687883'}\n`;
  sql += `-- Target Cloud Firestore Database: ${databaseId || 'ai-studio-falconrodmakerpo-4ec08e17-6c91-4aca-b59a-d747b503ca3a'}\n`;
  sql += `-- Owner / Authenticated Account: ${userEmail || 'umarzaman7777777@gmail.com'}\n`;
  sql += `-- Engine Compatibility: SQLite 3 / PostgreSQL 14+ / MySQL 8.0+ / MariaDB\n`;
  sql += `-- =====================================================================\n\n`;

  sql += `BEGIN TRANSACTION;\n\n`;

  // 1. Table: products
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: products\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS products (\n`;
  sql += `  id INTEGER PRIMARY KEY,\n`;
  sql += `  name VARCHAR(255) NOT NULL,\n`;
  sql += `  category VARCHAR(100),\n`;
  sql += `  price DECIMAL(10, 2) DEFAULT 0.00,\n`;
  sql += `  stock INTEGER DEFAULT 0,\n`;
  sql += `  reorder_level INTEGER DEFAULT 5,\n`;
  sql += `  color VARCHAR(50),\n`;
  sql += `  size VARCHAR(50),\n`;
  sql += `  gauge VARCHAR(50),\n`;
  sql += `  weight VARCHAR(50)\n`;
  sql += `);\n\n`;

  if (appState.products && appState.products.length > 0) {
    sql += `INSERT INTO products (id, name, category, price, stock, reorder_level, color, size, gauge, weight) VALUES\n`;
    const rows = appState.products.map(p => {
      return `  (${p.id}, ${sqlEscape(p.name)}, ${sqlEscape(p.cat)}, ${p.price || 0}, ${p.stock || 0}, ${p.reorderLevel || 0}, ${sqlEscape(p.color)}, ${sqlEscape(p.size)}, ${sqlEscape(p.gauge)}, ${sqlEscape(p.weight)})`;
    });
    sql += rows.join(',\n') + ';\n\n';
  }

  // 2. Table: factories
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: factories (Vendors / Industrial Clients)\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS factories (\n`;
  sql += `  name VARCHAR(255) PRIMARY KEY,\n`;
  sql += `  location VARCHAR(255),\n`;
  sql += `  contact VARCHAR(100)\n`;
  sql += `);\n\n`;

  if (appState.factories && appState.factories.length > 0) {
    sql += `INSERT INTO factories (name, location, contact) VALUES\n`;
    const rows = appState.factories.map(f => {
      return `  (${sqlEscape(f.name)}, ${sqlEscape(f.location)}, ${sqlEscape(f.contact)})`;
    });
    sql += rows.join(',\n') + ';\n\n';
  }

  // 3. Table: transactions
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: transactions (Sales, Orders, Deliveries)\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS transactions (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  transaction_date VARCHAR(20),\n`;
  sql += `  transaction_time VARCHAR(20),\n`;
  sql += `  party_name VARCHAR(255),\n`;
  sql += `  item_count INTEGER DEFAULT 0,\n`;
  sql += `  items_summary TEXT,\n`;
  sql += `  total_amount DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  is_paid BOOLEAN DEFAULT FALSE,\n`;
  sql += `  payment_method VARCHAR(50),\n`;
  sql += `  is_confirmed BOOLEAN DEFAULT TRUE,\n`;
  sql += `  is_job_work BOOLEAN DEFAULT FALSE,\n`;
  sql += `  written_off DECIMAL(10, 2) DEFAULT 0.00\n`;
  sql += `);\n\n`;

  if (appState.transactions && appState.transactions.length > 0) {
    sql += `INSERT INTO transactions (id, transaction_date, transaction_time, party_name, item_count, items_summary, total_amount, is_paid, payment_method, is_confirmed, is_job_work, written_off) VALUES\n`;
    const rows = appState.transactions.map(t => {
      return `  (${sqlEscape(t.id)}, ${sqlEscape(t.date)}, ${sqlEscape(t.time)}, ${sqlEscape(t.factory)}, ${t.itemCount || 0}, ${sqlEscape(t.itemsSummary)}, ${t.total || 0}, ${t.paid ? 'TRUE' : 'FALSE'}, ${sqlEscape(t.method)}, ${t.confirmed ? 'TRUE' : 'FALSE'}, ${t.isJobWork ? 'TRUE' : 'FALSE'}, ${t.writtenOff || 0})`;
    });
    sql += rows.join(',\n') + ';\n\n';
  }

  // 4. Table: expenses
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: expenses\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS expenses (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  category VARCHAR(100),\n`;
  sql += `  amount DECIMAL(10, 2) NOT NULL,\n`;
  sql += `  expense_date VARCHAR(20),\n`;
  sql += `  payment_method VARCHAR(50),\n`;
  sql += `  description TEXT\n`;
  sql += `);\n\n`;

  if (appState.expenses && appState.expenses.length > 0) {
    sql += `INSERT INTO expenses (id, category, amount, expense_date, payment_method, description) VALUES\n`;
    const rows = appState.expenses.map(e => {
      return `  (${sqlEscape(e.id)}, ${sqlEscape(e.category)}, ${e.amount || 0}, ${sqlEscape(e.date)}, ${sqlEscape(e.method)}, ${sqlEscape(e.desc)})`;
    });
    sql += rows.join(',\n') + ';\n\n';
  }

  // 5. Table: raw_stock
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: raw_stock (Raw Material Inventory)\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS raw_stock (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  name VARCHAR(255) NOT NULL,\n`;
  sql += `  category VARCHAR(100),\n`;
  sql += `  quantity DECIMAL(10, 2) DEFAULT 0,\n`;
  sql += `  unit VARCHAR(50),\n`;
  sql += `  weight DECIMAL(10, 2) DEFAULT 0,\n`;
  sql += `  low_stock_threshold DECIMAL(10, 2) DEFAULT 10,\n`;
  sql += `  last_updated VARCHAR(50)\n`;
  sql += `);\n\n`;

  if (appState.rawStock && appState.rawStock.length > 0) {
    sql += `INSERT INTO raw_stock (id, name, category, quantity, unit, weight, low_stock_threshold, last_updated) VALUES\n`;
    const rows = appState.rawStock.map((r, idx) => {
      const idVal = r.id || `raw_${idx + 1}`;
      return `  (${sqlEscape(idVal)}, ${sqlEscape(r.name)}, ${sqlEscape(r.category)}, ${r.quantity || r.items || 0}, ${sqlEscape(r.unit || 'units')}, ${r.weight || 0}, ${r.lowStockThreshold || 10}, ${sqlEscape(r.lastUpdated)})`;
    });
    sql += rows.join(',\n') + ';\n\n';
  }

  // 6. Table: customer_ledgers
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: customer_ledger_entries\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS customer_ledger_entries (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  party_name VARCHAR(255) NOT NULL,\n`;
  sql += `  entry_date VARCHAR(20),\n`;
  sql += `  description TEXT,\n`;
  sql += `  debit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  credit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  payment_method VARCHAR(50),\n`;
  sql += `  cheque_status VARCHAR(50)\n`;
  sql += `);\n\n`;

  if (appState.customerLedgers) {
    const allLedgerRows: string[] = [];
    const ledgerList = Array.isArray(appState.customerLedgers)
      ? appState.customerLedgers.map(acc => [acc?.name || 'Unknown Party', acc] as const)
      : Object.entries(appState.customerLedgers as Record<string, any>);

    ledgerList.forEach(([partyKey, account]) => {
      const partyName = account?.name || String(partyKey || 'Unknown Party');
      if (account && Array.isArray(account.entries)) {
        account.entries.forEach((entry: any) => {
          allLedgerRows.push(
            `  (${sqlEscape(entry.id)}, ${sqlEscape(partyName)}, ${sqlEscape(entry.date)}, ${sqlEscape(entry.desc)}, ${entry.debit || 0}, ${entry.credit || 0}, ${sqlEscape(entry.method)}, ${sqlEscape(entry.chequeStatus)})`
          );
        });
      }
    });

    if (allLedgerRows.length > 0) {
      sql += `INSERT INTO customer_ledger_entries (id, party_name, entry_date, description, debit, credit, payment_method, cheque_status) VALUES\n`;
      sql += allLedgerRows.join(',\n') + ';\n\n';
    }
  }

  // ---------------------------------------------------------------------
  // 7 & 8. Tables: labour_workers & labour_entries
  // ---------------------------------------------------------------------
  const resolvedWorkers =
    Array.isArray(appState.workers) && appState.workers.length > 0
      ? appState.workers
      : Array.isArray(appState.labourWorkers)
      ? appState.labourWorkers
      : [];

  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: labour_workers\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS labour_workers (\n`;
  sql += `  name VARCHAR(255) PRIMARY KEY,\n`;
  sql += `  work_type VARCHAR(100),\n`;
  sql += `  rate_type VARCHAR(50),\n`;
  sql += `  rate DECIMAL(10, 2) DEFAULT 0.00\n`;
  sql += `);\n\n`;

  if (resolvedWorkers.length > 0) {
    sql += `INSERT INTO labour_workers (name, work_type, rate_type, rate) VALUES\n`;
    const wRows = resolvedWorkers.map(w =>
      `  (${sqlEscape(w.name)}, ${sqlEscape(w.workType)}, ${sqlEscape(w.rateType)}, ${w.rate || 0})`
    );
    sql += wRows.join(',\n') + ';\n\n';
  }

  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: labour_entries (By Item & By Daily Wage)\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS labour_entries (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  worker_name VARCHAR(255) NOT NULL,\n`;
  sql += `  entry_date VARCHAR(20),\n`;
  sql += `  kind VARCHAR(50),\n`;
  sql += `  status VARCHAR(50),\n`;
  sql += `  item_name VARCHAR(255),\n`;
  sql += `  size VARCHAR(50),\n`;
  sql += `  item_components TEXT,\n`;
  sql += `  work_type VARCHAR(100),\n`;
  sql += `  duty_shift VARCHAR(50),\n`;
  sql += `  shifts DECIMAL(10, 2),\n`;
  sql += `  units DECIMAL(10, 2),\n`;
  sql += `  rate DECIMAL(10, 2),\n`;
  sql += `  daily_wage_rate DECIMAL(10, 2),\n`;
  sql += `  debit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  credit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  note TEXT\n`;
  sql += `);\n\n`;

  if (resolvedWorkers.length > 0) {
    const allLabourRows: string[] = [];
    resolvedWorkers.forEach(w => {
      if (Array.isArray(w.entries)) {
        w.entries.forEach(e => {
          allLabourRows.push(
            `  (${sqlEscape(e.id)}, ${sqlEscape(w.name)}, ${sqlEscape(e.date)}, ${sqlEscape(e.kind)}, ${sqlEscape(e.status)}, ${sqlEscape(e.itemName || e.productName)}, ${sqlEscape(e.size)}, ${sqlEscape(e.itemComponents)}, ${sqlEscape(e.workType)}, ${sqlEscape(e.dutyShift)}, ${e.shifts ?? 'NULL'}, ${e.units ?? e.qty ?? 'NULL'}, ${e.rate ?? 'NULL'}, ${e.dailyWageRate ?? 'NULL'}, ${e.debit || 0}, ${e.credit || 0}, ${sqlEscape(e.note)})`
          );
        });
      }
    });

    if (allLabourRows.length > 0) {
      sql += `INSERT INTO labour_entries (id, worker_name, entry_date, kind, status, item_name, size, item_components, work_type, duty_shift, shifts, units, rate, daily_wage_rate, debit, credit, note) VALUES\n`;
      sql += allLabourRows.join(',\n') + ';\n\n';
    }
  }

  // ---------------------------------------------------------------------
  // 9. Table: paint_ledger_entries (Painters & Coating Ledgers)
  // ---------------------------------------------------------------------
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: paint_ledger_entries\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS paint_ledger_entries (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  painter_name VARCHAR(255) NOT NULL,\n`;
  sql += `  entry_date VARCHAR(20),\n`;
  sql += `  color VARCHAR(100),\n`;
  sql += `  description TEXT,\n`;
  sql += `  debit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  credit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  payment_method VARCHAR(50)\n`;
  sql += `);\n\n`;

  if (Array.isArray(appState.painters)) {
    const paintRows: string[] = [];
    appState.painters.forEach(p => {
      if (Array.isArray(p.entries)) {
        p.entries.forEach(e => {
          paintRows.push(
            `  (${sqlEscape(e.id)}, ${sqlEscape(p.name)}, ${sqlEscape(e.date)}, ${sqlEscape(e.color)}, ${sqlEscape(e.desc)}, ${e.debit || 0}, ${e.credit || 0}, ${sqlEscape(e.method)})`
          );
        });
      }
    });
    if (paintRows.length > 0) {
      sql += `INSERT INTO paint_ledger_entries (id, painter_name, entry_date, color, description, debit, credit, payment_method) VALUES\n`;
      sql += paintRows.join(',\n') + ';\n\n';
    }
  }

  // ---------------------------------------------------------------------
  // 10. Table: raw_supplier_entries (Raw Material Purchases & Cheques)
  // ---------------------------------------------------------------------
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: raw_supplier_entries\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS raw_supplier_entries (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  supplier_name VARCHAR(255) NOT NULL,\n`;
  sql += `  entry_date VARCHAR(20),\n`;
  sql += `  stock_name VARCHAR(255),\n`;
  sql += `  weight_in DECIMAL(10, 2),\n`;
  sql += `  debit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  credit DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  payment_method VARCHAR(50),\n`;
  sql += `  cheque_no VARCHAR(64),\n`;
  sql += `  cheque_status VARCHAR(50)\n`;
  sql += `);\n\n`;

  if (Array.isArray(appState.rawSuppliers)) {
    const rawSupRows: string[] = [];
    appState.rawSuppliers.forEach(s => {
      if (Array.isArray(s.entries)) {
        s.entries.forEach(e => {
          rawSupRows.push(
            `  (${sqlEscape(e.id)}, ${sqlEscape(s.name)}, ${sqlEscape(e.date)}, ${sqlEscape(e.stockName)}, ${e.weightIn ?? 'NULL'}, ${e.debit || 0}, ${e.credit || 0}, ${sqlEscape(e.method)}, ${sqlEscape(e.chequeNo)}, ${sqlEscape(e.chequeStatus)})`
          );
        });
      }
    });
    if (rawSupRows.length > 0) {
      sql += `INSERT INTO raw_supplier_entries (id, supplier_name, entry_date, stock_name, weight_in, debit, credit, payment_method, cheque_no, cheque_status) VALUES\n`;
      sql += rawSupRows.join(',\n') + ';\n\n';
    }
  }

  // ---------------------------------------------------------------------
  // 11. Table: withdrawals (Owner / Cash Withdrawals)
  // ---------------------------------------------------------------------
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: withdrawals\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS withdrawals (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  withdrawal_date VARCHAR(20),\n`;
  sql += `  description TEXT,\n`;
  sql += `  amount DECIMAL(12, 2) DEFAULT 0.00,\n`;
  sql += `  payment_method VARCHAR(50),\n`;
  sql += `  withdrawn_by VARCHAR(100)\n`;
  sql += `);\n\n`;

  if (Array.isArray(appState.withdrawals) && appState.withdrawals.length > 0) {
    sql += `INSERT INTO withdrawals (id, withdrawal_date, description, amount, payment_method, withdrawn_by) VALUES\n`;
    const wdRows = appState.withdrawals.map(w =>
      `  (${sqlEscape(w.id)}, ${sqlEscape(w.date)}, ${sqlEscape(w.desc)}, ${w.amount || 0}, ${sqlEscape(w.method)}, ${sqlEscape(w.withdrawnBy)})`
    );
    sql += wdRows.join(',\n') + ';\n\n';
  }

  // ---------------------------------------------------------------------
  // 12. Table: product_returns (Defective & Rework Logs)
  // ---------------------------------------------------------------------
  const resolvedReturns =
    Array.isArray(appState.productReturns) && appState.productReturns.length > 0
      ? appState.productReturns
      : Array.isArray(appState.returns)
      ? appState.returns
      : [];

  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `-- Table: product_returns\n`;
  sql += `-- ---------------------------------------------------------------------\n`;
  sql += `CREATE TABLE IF NOT EXISTS product_returns (\n`;
  sql += `  id VARCHAR(64) PRIMARY KEY,\n`;
  sql += `  return_date VARCHAR(20),\n`;
  sql += `  party_name VARCHAR(255),\n`;
  sql += `  product_name VARCHAR(255),\n`;
  sql += `  quantity INTEGER DEFAULT 0,\n`;
  sql += `  status VARCHAR(50),\n`;
  sql += `  reason TEXT\n`;
  sql += `);\n\n`;

  if (resolvedReturns.length > 0) {
    sql += `INSERT INTO product_returns (id, return_date, party_name, product_name, quantity, status, reason) VALUES\n`;
    const retRows = resolvedReturns.map(r =>
      `  (${sqlEscape(r.id)}, ${sqlEscape(r.date)}, ${sqlEscape(r.factory)}, ${sqlEscape(r.productName || r.product)}, ${r.qty ?? r.quantity ?? 0}, ${sqlEscape(r.status)}, ${sqlEscape(r.reason)})`
    );
    sql += retRows.join(',\n') + ';\n\n';
  }

  sql += `COMMIT;\n`;
  sql += `-- End of Falcon Rod Maker SQL Database Dump\n`;

  return sql;
}

/**
 * Initiates browser download of the generated .sql file.
 */
export function downloadSQLFile(appState: AppState, userEmail?: string, projectId?: string, databaseId?: string): void {
  const sqlContent = generateSQLDump(appState, userEmail, projectId, databaseId);
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const filename = `Falcon_ERP_Database_Dump_${today}.sql`;
  const blob = new Blob([sqlContent], { type: 'application/sql;charset=utf-8;' });
  const dataUrl = `data:application/sql;charset=utf-8,${encodeURIComponent(sqlContent)}`;

  triggerUniversalDownload({
    fileName: filename,
    content: blob,
    dataUrl,
    mimeType: 'application/sql',
    format: 'sql',
    rawContent: sqlContent,
    title: 'Falcon Database SQL Dump'
  });
}

/**
 * Returns structured metadata on all tables for the interactive schema browser.
 */
export function getSQLTableSummaries(appState: AppState): SQLTableSummary[] {
  let ledgerCount = 0;
  if (appState.customerLedgers) {
    const accounts = Array.isArray(appState.customerLedgers)
      ? appState.customerLedgers
      : Object.values(appState.customerLedgers as Record<string, any>);
    accounts.forEach(acc => {
      if (acc && Array.isArray(acc.entries)) ledgerCount += acc.entries.length;
    });
  }

  const resolvedWorkers =
    Array.isArray(appState.workers) && appState.workers.length > 0
      ? appState.workers
      : Array.isArray(appState.labourWorkers)
      ? appState.labourWorkers
      : [];

  const paintEntryCount = Array.isArray(appState.painters)
    ? appState.painters.reduce((sum, p) => sum + (p.entries?.length || 0), 0)
    : 0;

  const rawSupplierEntryCount = Array.isArray(appState.rawSuppliers)
    ? appState.rawSuppliers.reduce((sum, s) => sum + (s.entries?.length || 0), 0)
    : 0;

  const resolvedReturns =
    Array.isArray(appState.productReturns) && appState.productReturns.length > 0
      ? appState.productReturns
      : Array.isArray(appState.returns)
      ? appState.returns
      : [];

  return [
    {
      tableName: 'products',
      rowCount: appState.products?.length || 0,
      columns: [
        { name: 'id', type: 'INTEGER (PK)' },
        { name: 'name', type: 'VARCHAR(255)' },
        { name: 'category', type: 'VARCHAR(100)' },
        { name: 'price', type: 'DECIMAL(10,2)' },
        { name: 'stock', type: 'INTEGER' },
        { name: 'reorder_level', type: 'INTEGER' },
        { name: 'color', type: 'VARCHAR(50)' },
        { name: 'size', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT id, name, category, price, stock FROM products ORDER BY id ASC LIMIT 5;'
    },
    {
      tableName: 'transactions',
      rowCount: appState.transactions?.length || 0,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'party_name', type: 'VARCHAR(255)' },
        { name: 'transaction_date', type: 'VARCHAR(20)' },
        { name: 'total_amount', type: 'DECIMAL(12,2)' },
        { name: 'is_paid', type: 'BOOLEAN' },
        { name: 'payment_method', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT id, party_name, transaction_date, total_amount, is_paid FROM transactions ORDER BY transaction_date DESC LIMIT 5;'
    },
    {
      tableName: 'factories',
      rowCount: appState.factories?.length || 0,
      columns: [
        { name: 'name', type: 'VARCHAR(255) (PK)' },
        { name: 'location', type: 'VARCHAR(255)' },
        { name: 'contact', type: 'VARCHAR(100)' }
      ],
      sampleSQL: 'SELECT name, location, contact FROM factories ORDER BY name ASC;'
    },
    {
      tableName: 'expenses',
      rowCount: appState.expenses?.length || 0,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'category', type: 'VARCHAR(100)' },
        { name: 'amount', type: 'DECIMAL(10,2)' },
        { name: 'expense_date', type: 'VARCHAR(20)' },
        { name: 'payment_method', type: 'VARCHAR(50)' },
        { name: 'description', type: 'TEXT' }
      ],
      sampleSQL: 'SELECT category, SUM(amount) AS total_spent FROM expenses GROUP BY category;'
    },
    {
      tableName: 'raw_stock',
      rowCount: appState.rawStock?.length || 0,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'name', type: 'VARCHAR(255)' },
        { name: 'category', type: 'VARCHAR(100)' },
        { name: 'quantity', type: 'DECIMAL(10,2)' },
        { name: 'unit', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT name, quantity, unit, low_stock_threshold FROM raw_stock WHERE quantity <= low_stock_threshold;'
    },
    {
      tableName: 'customer_ledger_entries',
      rowCount: ledgerCount,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'party_name', type: 'VARCHAR(255)' },
        { name: 'entry_date', type: 'VARCHAR(20)' },
        { name: 'debit', type: 'DECIMAL(12,2)' },
        { name: 'credit', type: 'DECIMAL(12,2)' },
        { name: 'payment_method', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT party_name, SUM(debit) - SUM(credit) AS net_balance FROM customer_ledger_entries GROUP BY party_name;'
    },
    {
      tableName: 'labour_workers',
      rowCount: resolvedWorkers.length,
      columns: [
        { name: 'name', type: 'VARCHAR(255) (PK)' },
        { name: 'work_type', type: 'VARCHAR(100)' },
        { name: 'rate_type', type: 'VARCHAR(50)' },
        { name: 'rate', type: 'DECIMAL(10,2)' }
      ],
      sampleSQL: 'SELECT name, work_type, rate_type, rate FROM labour_workers ORDER BY name ASC;'
    },
    {
      tableName: 'labour_entries',
      rowCount: resolvedWorkers.reduce((acc, w) => acc + (w.entries?.length || 0), 0),
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'worker_name', type: 'VARCHAR(255)' },
        { name: 'entry_date', type: 'VARCHAR(20)' },
        { name: 'kind', type: 'VARCHAR(50)' },
        { name: 'status', type: 'VARCHAR(50)' },
        { name: 'item_name', type: 'VARCHAR(255)' },
        { name: 'item_components', type: 'TEXT' },
        { name: 'work_type', type: 'VARCHAR(100)' },
        { name: 'duty_shift', type: 'VARCHAR(50)' },
        { name: 'shifts', type: 'DECIMAL(10,2)' },
        { name: 'units', type: 'DECIMAL(10,2)' },
        { name: 'rate', type: 'DECIMAL(10,2)' },
        { name: 'daily_wage_rate', type: 'DECIMAL(10,2)' },
        { name: 'debit', type: 'DECIMAL(12,2)' },
        { name: 'credit', type: 'DECIMAL(12,2)' }
      ],
      sampleSQL: 'SELECT worker_name, entry_date, item_name, work_type, debit, credit FROM labour_entries ORDER BY entry_date DESC LIMIT 10;'
    },
    {
      tableName: 'paint_ledger_entries',
      rowCount: paintEntryCount,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'painter_name', type: 'VARCHAR(255)' },
        { name: 'entry_date', type: 'VARCHAR(20)' },
        { name: 'color', type: 'VARCHAR(100)' },
        { name: 'debit', type: 'DECIMAL(12,2)' },
        { name: 'credit', type: 'DECIMAL(12,2)' }
      ],
      sampleSQL: 'SELECT painter_name, color, SUM(credit) - SUM(debit) AS balance FROM paint_ledger_entries GROUP BY painter_name, color;'
    },
    {
      tableName: 'raw_supplier_entries',
      rowCount: rawSupplierEntryCount,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'supplier_name', type: 'VARCHAR(255)' },
        { name: 'entry_date', type: 'VARCHAR(20)' },
        { name: 'stock_name', type: 'VARCHAR(255)' },
        { name: 'weight_in', type: 'DECIMAL(10,2)' },
        { name: 'cheque_no', type: 'VARCHAR(64)' }
      ],
      sampleSQL: 'SELECT supplier_name, SUM(credit) - SUM(debit) AS payable FROM raw_supplier_entries GROUP BY supplier_name;'
    },
    {
      tableName: 'withdrawals',
      rowCount: appState.withdrawals?.length || 0,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'withdrawal_date', type: 'VARCHAR(20)' },
        { name: 'description', type: 'TEXT' },
        { name: 'amount', type: 'DECIMAL(12,2)' },
        { name: 'payment_method', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT withdrawal_date, description, amount FROM withdrawals ORDER BY withdrawal_date DESC LIMIT 10;'
    },
    {
      tableName: 'product_returns',
      rowCount: resolvedReturns.length,
      columns: [
        { name: 'id', type: 'VARCHAR(64) (PK)' },
        { name: 'return_date', type: 'VARCHAR(20)' },
        { name: 'party_name', type: 'VARCHAR(255)' },
        { name: 'product_name', type: 'VARCHAR(255)' },
        { name: 'quantity', type: 'INTEGER' },
        { name: 'status', type: 'VARCHAR(50)' }
      ],
      sampleSQL: 'SELECT party_name, product_name, quantity, status FROM product_returns ORDER BY return_date DESC;'
    }
  ];
}

/**
 * Convenient alias for generating the full database ANSI SQL script
 */
export function generateFullDatabaseSQL(
  appState: AppState,
  projectId?: string,
  databaseId?: string,
  userEmail?: string
): string {
  return generateSQLDump(appState, userEmail, projectId, databaseId);
}

