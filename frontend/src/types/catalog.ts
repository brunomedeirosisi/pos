export type Product = {
  group_name?: string | null;
  id: string;
  legacy_code: string | null;
  name: string;
  barcode: string | null;
  group_id: string | null;
  reference: string | null;
  min_stock: number | null;
  current_stock: number;
  stock_version?: string;
  price_cash: number | null;
  price_base: number | null;
};

export type ProductInput = {
  name: string;
  barcode?: string | null;
  group_id?: string | null;
  reference?: string | null;
  min_stock?: number | null;
  price_cash?: number | null;
  price_base?: number | null;
};

export type ProductCreateInput = ProductInput & { initial_stock?: number };

export type StockAdjustmentInput = {
  request_id: string;
  expected_version: string;
  new_quantity: number;
  reason: string;
};
export type StockAdjustmentResult = {
  id: string;
  product_id: string;
  previous_quantity: number;
  new_quantity: number;
  difference: number;
  stock_version: string;
};
export type StockAdjustmentHistory = {
  id: string;
  created_at: string;
  product_id: string;
  product_code: string | null;
  product_name: string;
  user_id: string;
  user_name: string;
  role: string;
  previous_quantity: number;
  new_quantity: number;
  difference: number;
  reason: string;
  movement_type: 'increase' | 'decrease';
};

export type ProductGroup = {
  id: string;
  legacy_code: string | null;
  name: string;
};

export type ProductGroupInput = {
  legacy_code?: string | null;
  name: string;
};

export type CustomerStatus = "active" | "delinquent" | "inactive";

export type Customer = {
  id: string;
  legacy_code: string | null;
  name: string;
  cpf: string | null;
  address: string | null;
  city: string | null;
  uf: string | null;
  cep: string | null;
  phone: string | null;
  status: CustomerStatus;
  credit_limit: number | null;
  notes: string | null;
};

export type CustomerInput = {
  name: string;
  cpf?: string | null;
  address?: string | null;
  city?: string | null;
  uf?: string | null;
  cep?: string | null;
  phone?: string | null;
  status?: CustomerStatus;
  credit_limit?: number | null;
  notes?: string | null;
};

export type CustomerListItem = Customer & { current_balance?: number };
export type CustomerOverview = {
  total_customers: number;
  financial?: {
    customers_with_debt: number;
    customers_without_debt: number;
    customers_with_credit: number;
    total_debt: number;
    total_credit: number;
    debt_percentage: number;
    average_debt: number;
    largest_debt: number;
  };
};

export type LegacyBalanceReconciliation = {
  source_field: "CLIENTES.DBF.DEBITO";
  source_balance: number;
  reconstructed_balance: number;
  adjustment: number;
  source_sha256: string;
  import_session_id: string;
  reconciled_at: string;
};

export type CustomerTotals = {
  legacy_balance?: LegacyBalanceReconciliation;
  total_charges: number;
  total_payments: number;
  current_balance: number;
  last_payment_date: string | null;
};

export type CustomerDetails = Customer & {
  totals: CustomerTotals;
};

export type CustomerPaymentMethod =
  "cash" | "card" | "bank" | "other" | "legacy";

export type CustomerPayment = {
  issued_at?: string | null;
  id: string;
  amount: number;
  payment_date: string | null;
  method: CustomerPaymentMethod;
  reference: string | null;
  notes: string | null;
  received_by: string | null;
  received_by_name: string | null;
  source: "manual" | "legacy";
  created_at: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancelled_by_name?: string | null;
  cancellation_reason?: string | null;
};

export type CustomerPaymentInput = {
  amount: number;
  payment_date?: string | null;
  method?: Exclude<CustomerPaymentMethod, "legacy">;
  reference?: string | null;
  notes?: string | null;
};

export type CustomerPaymentsFilters = {
  start_date?: string;
  end_date?: string;
  method?: CustomerPaymentMethod;
  sort?: "asc" | "desc";
  page?: number;
  page_size?: number;
  limit?: number;
};

export type CustomerPaymentsSummary = {
  legacy_balance?: LegacyBalanceReconciliation;
  total_debt: number;
  total_paid: number;
  current_balance: number;
  filtered_total_paid: number;
  filtered_count: number;
  applied_filters: {
    start_date: string | null;
    end_date: string | null;
    method: CustomerPaymentMethod | null;
    sort: "asc" | "desc";
  };
};

export type CustomerPaymentsResponse = {
  payments: CustomerPayment[];
  summary: CustomerPaymentsSummary;
  pagination?: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
};

export type CustomerPaymentRegisterResponse = {
  payment: CustomerPayment;
  summary: {
    legacy_balance?: LegacyBalanceReconciliation;
    total_debt: number;
    total_paid: number;
    previous_balance: number;
    new_balance: number;
  };
  receipt_hint?: string;
};

export type CompanyInfo = {
  name: string;
  address: string;
  tax_id: string;
};

export type CustomerSummary = Pick<
  Customer,
  | "id"
  | "legacy_code"
  | "name"
  | "cpf"
  | "address"
  | "city"
  | "uf"
  | "cep"
  | "phone"
>;

export type CustomerPaymentReceipt = {
  company: CompanyInfo;
  customer: CustomerSummary;
  payment: CustomerPayment & { code: string };
  balances: {
    legacy_balance?: LegacyBalanceReconciliation;
    historical_balance_unavailable?: boolean;
    total_debt: number;
    total_paid: number;
    previous_balance: number | null;
    payment_amount: number;
    new_balance: number | null;
  };
  generated_at: string;
};

export type CustomerPaymentHistoryReport = {
  coverage?: { complete: true; row_count: number; row_limit: number };
  generated_at: string;
  company: CompanyInfo;
  customer: CustomerSummary;
  payments: CustomerPayment[];
  summary: CustomerPaymentsSummary;
};

export type CustomerSale = {
  issued_at?: string | null;
  id: string;
  emission_date: string | null;
  order_number: string | null;
  total: number | null;
  pending_amount: number | null;
  status: "draft" | "completed" | "cancelled";
  seller_id: string | null;
  seller_name: string | null;
  items: CustomerSaleItem[];
};

export type CustomerSaleItem = {
  id: string;
  product_id: string | null;
  product_name: string | null;
  quantity: number;
  unit_price: number | null;
  total: number | null;
};

export type Seller = {
  id: string;
  legacy_code: string | null;
  name: string;
};

export type SellerInput = {
  legacy_code?: string | null;
  name: string;
};

export type PaymentTerm = {
  id: string;
  legacy_code: string | null;
  name: string;
};

export type PaymentTermInput = {
  legacy_code?: string | null;
  name: string;
};
