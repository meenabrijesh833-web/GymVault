const { createValidatedRouter } = require('../middleware/validatedRouter');
const router = createValidatedRouter();
const { pool } = require('../config/db');
const auth = require('../middleware/authMiddleware');
const saasMiddleware = require('../middleware/saasMiddleware');
const { requirePermission } = require('../middleware/rbac');
const { strictBody } = require('../middleware/strictRequest');
const {
    ValidationError,
    ensureDateOnly,
    ensureNumber,
    ensureTrimmedString,
    ensureChoice,
    isValidationError,
} = require('../utils/fieldValidation');
const { encryptSecret, decryptSecret } = require('../utils/secretCrypto');
const {
    BranchAccessError,
    DEFAULT_BRANCH_ID,
    branchSchemaMiddleware,
    getBranchName,
    getGymBranchDirectory,
    resolveBranchReadScope,
    resolveBranchWriteScope,
} = require('../utils/branchAccess');
const { cacheGet, cacheSet, buildCacheKey } = require('../utils/cache');

const FINANCE_OVERVIEW_TTL = 30; // seconds

const expenseBody = strictBody([
    'category',
    'vendor',
    'description',
    'amount',
    'bill_date',
    'payment_mode',
    'is_recurring',
    'recurrence_rule',
    'branch_id',
], {
    requiredFields: ['amount'],
    fieldRules: {
        category: { type: 'string', maxLength: 60 },
        vendor: { type: 'string', maxLength: 120 },
        description: { type: 'string', maxLength: 500 },
        amount: { type: 'number', min: 0.01, max: 1000000 },
        bill_date: { type: 'string', maxLength: 60 },
        payment_mode: { type: 'string', maxLength: 40 },
        is_recurring: { type: 'boolean' },
        recurrence_rule: { type: 'string', maxLength: 120 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const payrollPayoutSettingsBody = strictBody([
    'default_online_channel',
    'payout_note_prefix',
    'allow_cash_payouts',
    'allow_manual_bank_transfer',
], {
    allowEmpty: true,
    fieldRules: {
        default_online_channel: { type: 'string', enum: ['UPI', 'BANK_TRANSFER'], caseInsensitive: true },
        payout_note_prefix: { type: 'string', maxLength: 120 },
        allow_cash_payouts: { type: 'boolean' },
        allow_manual_bank_transfer: { type: 'boolean' },
    },
});
const payrollStaffDestinationBody = strictBody([
    'user_id',
    'upi_id',
    'bank_account_holder',
    'bank_account_number',
    'bank_ifsc',
    'bank_name',
    'notes',
    'clear_bank_account',
    'remove_destination',
], {
    fieldRules: {
        user_id: { type: 'integer', min: 1 },
        upi_id: { type: 'string', pattern: /^[a-z0-9._-]{2,}@[a-z][a-z0-9.-]{1,}$/i, maxLength: 120 },
        bank_account_holder: { type: 'string', maxLength: 120 },
        bank_account_number: { type: 'string', pattern: /^\d(?:[\d ]{4,22}\d)$/, maxLength: 30 },
        bank_ifsc: { type: 'string', pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/i },
        bank_name: { type: 'string', maxLength: 120 },
        notes: { type: 'string', maxLength: 500 },
        clear_bank_account: { type: 'boolean' },
        remove_destination: { type: 'boolean' },
    },
});
const payrollCreateBody = strictBody([
    'user_id',
    'pay_period',
    'base_pay',
    'commission',
    'deductions',
    'notes',
    'branch_id',
], {
    requiredFields: ['user_id', 'pay_period', 'base_pay'],
    fieldRules: {
        user_id: { type: 'integer', min: 1 },
        pay_period: { type: 'string', minLength: 1, maxLength: 30 },
        base_pay: { type: 'number', min: 0, max: 10000000 },
        commission: { type: 'number', min: 0, max: 10000000 },
        deductions: { type: 'number', min: 0, max: 10000000 },
        notes: { type: 'string', maxLength: 1000 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const payrollUpdateBody = strictBody([
    'base_pay',
    'commission',
    'deductions',
    'notes',
    'status',
    'rejection_reason',
    'payout_mode',
    'payout_channel',
    'payout_destination_label',
    'payout_reference',
    'payout_notes',
    'branch_id',
], {
    allowEmpty: true,
    fieldRules: {
        base_pay: { type: 'number', min: 0, max: 10000000 },
        commission: { type: 'number', min: 0, max: 10000000 },
        deductions: { type: 'number', min: 0, max: 10000000 },
        notes: { type: 'string', maxLength: 1000 },
        status: { type: 'string', enum: ['PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED'], caseInsensitive: true },
        rejection_reason: { type: 'string', maxLength: 500 },
        payout_mode: { type: 'string', enum: ['CASH', 'ONLINE'], caseInsensitive: true },
        payout_channel: { type: 'string', enum: ['CASH', 'UPI_INTENT', 'BANK_TRANSFER'], caseInsensitive: true },
        payout_destination_label: { type: 'string', maxLength: 160 },
        payout_reference: { type: 'string', maxLength: 120 },
        payout_notes: { type: 'string', maxLength: 1000 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const payrollAutoConfigBody = strictBody(['user_id', 'base_pay', 'pay_day', 'auto_enabled'], {
    fieldRules: {
        user_id: { type: 'integer', min: 1 },
        base_pay: { type: 'number', min: 0, max: 10000000 },
        pay_day: { type: 'integer', min: 1, max: 28 },
        auto_enabled: { type: 'boolean' },
    },
});
const posProductBody = strictBody([
    'name',
    'price',
    'category',
    'cost_price',
    'stock_qty',
    'product_type',
    'track_stock',
    'bundle_items',
    'low_stock_threshold',
    'sku',
    'branch_id',
], {
    requiredFields: ['name', 'price'],
    fieldRules: {
        name: { type: 'string', minLength: 1, maxLength: 120 },
        price: { type: 'number', min: 0, max: 1000000 },
        category: { type: 'string', maxLength: 60 },
        cost_price: { type: 'number', min: 0, max: 1000000 },
        stock_qty: { type: 'number', min: 0, max: 1000000 },
        product_type: { type: 'string', enum: ['SINGLE', 'SERVICE', 'BUNDLE'], caseInsensitive: true },
        track_stock: { type: 'boolean' },
        bundle_items: { type: 'array', maxItems: 25 },
        low_stock_threshold: { type: 'number', min: 0, max: 1000000 },
        sku: { type: 'string', maxLength: 120 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const posProductUpdateBody = strictBody([
    'name',
    'price',
    'category',
    'cost_price',
    'stock_qty',
    'product_type',
    'track_stock',
    'bundle_items',
    'low_stock_threshold',
    'sku',
    'is_active',
    'branch_id',
], {
    fieldRules: {
        name: { type: 'string', minLength: 1, maxLength: 120 },
        price: { type: 'number', min: 0, max: 1000000 },
        category: { type: 'string', maxLength: 60 },
        cost_price: { type: 'number', min: 0, max: 1000000 },
        stock_qty: { type: 'number', min: 0, max: 1000000 },
        product_type: { type: 'string', enum: ['SINGLE', 'SERVICE', 'BUNDLE'], caseInsensitive: true },
        track_stock: { type: 'boolean' },
        bundle_items: { type: 'array', maxItems: 25 },
        low_stock_threshold: { type: 'number', min: 0, max: 1000000 },
        sku: { type: 'string', maxLength: 120 },
        is_active: { type: 'boolean' },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const posSaleBody = strictBody(['member_id', 'items', 'payment_mode', 'notes', 'branch_id'], {
    requiredFields: ['items'],
    fieldRules: {
        member_id: { type: 'integer', min: 1 },
        items: { type: 'array', minItems: 1, maxItems: 100 },
        payment_mode: { type: 'string', enum: ['CASH', 'ONLINE', 'CARD', 'UPI'], caseInsensitive: true },
        notes: { type: 'string', maxLength: 1000 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});
const posVoidBody = strictBody(['reason'], {
    allowEmpty: true,
    fieldRules: { reason: { type: 'string', maxLength: 500 } },
});
const posStockAdjustmentBody = strictBody(['adjustment', 'reason'], {
    requiredFields: ['adjustment'],
    fieldRules: {
        adjustment: { type: 'integer', min: -1000000, max: 1000000 },
        reason: { type: 'string', maxLength: 500 },
    },
});
const accessPolicyBody = strictBody([
    'plan_id',
    'name',
    'allowed_days',
    'allowed_from',
    'allowed_to',
    'is_offpeak_only',
    'enforce_freeze',
    'max_daily_visits',
], {
    allowEmpty: true,
    fieldRules: {
        plan_id: { type: 'integer', min: 1 },
        name: { type: 'string', maxLength: 120 },
        allowed_days: { type: 'string', pattern: /^(?:MON|TUE|WED|THU|FRI|SAT|SUN)(?:,(?:MON|TUE|WED|THU|FRI|SAT|SUN))*$/i, maxLength: 27 },
        allowed_from: { type: 'string', pattern: /^\d{2}:\d{2}(?::\d{2})?$/ },
        allowed_to: { type: 'string', pattern: /^\d{2}:\d{2}(?::\d{2})?$/ },
        is_offpeak_only: { type: 'boolean' },
        enforce_freeze: { type: 'boolean' },
        max_daily_visits: { type: 'integer', min: 0, max: 1000 },
    },
});
const accessPolicyUpdateBody = strictBody([
    'plan_id',
    'name',
    'allowed_days',
    'allowed_from',
    'allowed_to',
    'is_offpeak_only',
    'enforce_freeze',
    'max_daily_visits',
    'is_active',
], {
    allowEmpty: true,
    fieldRules: {
        plan_id: { type: 'integer', min: 1 },
        name: { type: 'string', maxLength: 120 },
        allowed_days: { type: 'string', pattern: /^(?:MON|TUE|WED|THU|FRI|SAT|SUN)(?:,(?:MON|TUE|WED|THU|FRI|SAT|SUN))*$/i, maxLength: 27 },
        allowed_from: { type: 'string', pattern: /^\d{2}:\d{2}(?::\d{2})?$/ },
        allowed_to: { type: 'string', pattern: /^\d{2}:\d{2}(?::\d{2})?$/ },
        is_offpeak_only: { type: 'boolean' },
        enforce_freeze: { type: 'boolean' },
        max_daily_visits: { type: 'integer', min: 0, max: 1000 },
        is_active: { type: 'boolean' },
    },
});
const emptyFinanceBody = strictBody([], { allowEmpty: true });
const optionalBranchBody = strictBody(['branch_id'], {
    allowEmpty: true,
    fieldRules: { branch_id: { type: 'string', maxLength: 60 } },
});

const gymId = (req) => { const v = Number.parseInt(req?.user?.gym_id ?? req?.user?.gymId, 10); return Number.isInteger(v) ? v : null; };
const posInt = (v, f = null) => { const p = Number.parseInt(v, 10); return Number.isInteger(p) && p > 0 ? p : f; };
const normalizePosProductType = (value) => {
    const normalized = String(value || 'SINGLE').trim().toUpperCase();
    return ['SINGLE', 'SERVICE', 'BUNDLE'].includes(normalized) ? normalized : 'SINGLE';
};
const normalizePosTrackStock = (productType, value) => {
    if (productType === 'SERVICE' || productType === 'BUNDLE') return false;
    return typeof value === 'boolean' ? value : true;
};
const normalizeBundleItems = (items = []) => {
    const quantities = new Map();
    for (const item of Array.isArray(items) ? items : []) {
        const productId = posInt(item?.product_id);
        const quantity = posInt(item?.quantity);
        if (!productId || !quantity) continue;
        quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }
    return Array.from(quantities.entries()).map(([product_id, quantity]) => ({ product_id, quantity }));
};
const parseDateBoundary = (value, endExclusive = false) => {
    const normalized = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
        return null;
    }

    const date = new Date(`${normalized}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
        return null;
    }

    if (endExclusive) {
        date.setDate(date.getDate() + 1);
    }

    return date;
};

const getFinancePeriodConfig = (value, fromValue, toValue) => {
    const period = String(value || '30d').trim().toLowerCase();
    const now = new Date();

    if (period === '30d') {
        return {
            key: '30d',
            label: 'Last 30 days',
            startAt: new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000)),
            endAt: null,
        };
    }

    if (period === 'custom') {
        const startAt = parseDateBoundary(fromValue, false);
        const endAt = parseDateBoundary(toValue, true);

        if (startAt && endAt && startAt < endAt) {
            return {
                key: 'custom',
                label: 'Custom range',
                startAt,
                endAt,
            };
        }
    }

    return { key: 'all', label: 'All time', startAt: null, endAt: null };
};

const normalizeExpenseInput = (value = {}) => ({
    category: ensureTrimmedString(value.category, { field: 'category', defaultValue: 'General', max: 60 }),
    vendor: ensureTrimmedString(value.vendor, { field: 'vendor', max: 120 }),
    description: ensureTrimmedString(value.description, { field: 'description', max: 500 }),
    amount: ensureNumber(value.amount, { field: 'amount', required: true, min: 0.01 }),
    billDate: ensureDateOnly(value.bill_date, { field: 'bill_date', defaultValue: new Date().toISOString().slice(0, 10) }),
    paymentMode: ensureTrimmedString(value.payment_mode, { field: 'payment_mode', defaultValue: 'Cash', max: 40 }),
    isRecurring: Boolean(value.is_recurring),
    recurrenceRule: ensureTrimmedString(value.recurrence_rule, { field: 'recurrence_rule', max: 120 }),
});

const normalizePayrollStatus = (value, fallback = 'PENDING_APPROVAL') => {
    const normalized = String(value || fallback).trim().toUpperCase();
    const allowed = new Set(['PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED']);
    return allowed.has(normalized) ? normalized : fallback;
};

const normalizePayrollPayoutMode = (value, { required = false, defaultValue = '' } = {}) => {
    const normalized = ensureChoice(value, {
        field: 'payout_mode',
        choices: ['CASH', 'ONLINE'],
        required,
        defaultValue: String(defaultValue || '').trim().toUpperCase(),
        uppercase: true,
    });

    if (!normalized) {
        return '';
    }

    return normalized === 'ONLINE' ? 'Online' : 'Cash';
};

const normalizePayrollOnlineChannel = (value, { defaultValue = 'UPI' } = {}) => ensureChoice(value, {
    field: 'default_online_channel',
    choices: ['UPI', 'BANK_TRANSFER'],
    defaultValue: String(defaultValue || 'UPI').trim().toUpperCase(),
    uppercase: true,
}) || 'UPI';

const normalizePayrollPayoutChannel = (value, { required = false, defaultValue = '' } = {}) => ensureChoice(value, {
    field: 'payout_channel',
    choices: ['CASH', 'UPI_INTENT', 'BANK_TRANSFER'],
    required,
    defaultValue: String(defaultValue || '').trim().toUpperCase(),
    uppercase: true,
}) || '';

const normalizePayrollUpiId = (value, { defaultValue = '' } = {}) => {
    const normalized = ensureTrimmedString(value, {
        field: 'upi_id',
        max: 120,
        defaultValue,
        lowercase: true,
    });

    if (!normalized) {
        return '';
    }

    if (!/^[a-z0-9._-]{2,}@[a-z][a-z0-9.-]{1,}$/i.test(normalized)) {
        throw new ValidationError('upi_id is invalid.');
    }

    return normalized;
};

const normalizePayrollBankAccountNumber = (value, { required = false, defaultValue = '' } = {}) => {
    const normalized = ensureTrimmedString(value, {
        field: 'bank_account_number',
        required,
        max: 40,
        defaultValue,
    }).replace(/\s+/g, '');

    if (!normalized) {
        return '';
    }

    if (!/^\d{6,24}$/.test(normalized)) {
        throw new ValidationError('bank_account_number is invalid.');
    }

    return normalized;
};

const normalizePayrollIfscCode = (value, { defaultValue = '' } = {}) => {
    const normalized = ensureTrimmedString(value, {
        field: 'bank_ifsc',
        max: 20,
        defaultValue,
        uppercase: true,
    });

    if (!normalized) {
        return '';
    }

    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalized)) {
        throw new ValidationError('bank_ifsc is invalid.');
    }

    return normalized;
};

const maskAccountNumber = (value) => {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length <= 4) return digits;
    return `${'•'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
};

const maskUpiId = (value) => {
    const normalized = String(value || '').trim();
    if (!normalized || !normalized.includes('@')) return normalized;
    const [handle, domain] = normalized.split('@');
    if (!handle) return normalized;
    const visibleHead = handle.slice(0, Math.min(3, handle.length));
    const visibleTail = handle.length > 3 ? handle.slice(-1) : '';
    const maskedMiddle = handle.length > 4 ? '•'.repeat(handle.length - visibleHead.length - visibleTail.length) : '•';
    return `${visibleHead}${maskedMiddle}${visibleTail}@${domain}`;
};

const buildPayrollDestinationLabel = ({ payoutChannel, upiId = '', bankName = '', accountMasked = '' }) => {
    if (payoutChannel === 'UPI_INTENT') {
        return upiId ? `UPI • ${maskUpiId(upiId)}` : 'UPI';
    }

    if (payoutChannel === 'BANK_TRANSFER') {
        const bankParts = [bankName, accountMasked].filter(Boolean);
        return bankParts.length > 0 ? `Bank • ${bankParts.join(' • ')}` : 'Bank transfer';
    }

    return 'Cash';
};

const buildGeneratedPayrollReference = (payrollId, prefix = 'PAY') => {
    const normalizedPrefix = String(prefix || 'PAY').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PAY';
    return `${normalizedPrefix}-${payrollId}-${Date.now().toString(36).toUpperCase()}`;
};

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

const serializePayrollPayoutSettings = (row = {}) => ({
    default_online_channel: normalizePayrollOnlineChannel(row.default_online_channel, { defaultValue: 'UPI' }),
    payout_note_prefix: ensureTrimmedString(row.payout_note_prefix, { field: 'payout_note_prefix', max: 120, defaultValue: 'Salary' }) || 'Salary',
    allow_cash_payouts: row.allow_cash_payouts !== false,
    allow_manual_bank_transfer: row.allow_manual_bank_transfer !== false,
    updated_at: row.updated_at || null,
    updated_by_name: row.updated_by_name || '',
});

const serializePayrollStaffDestination = (row = {}, branchDirectory = []) => {
    const accountNumber = decryptSecret(row.bank_account_number_enc || '');
    const accountMasked = maskAccountNumber(accountNumber);
    const upiId = String(row.upi_id || '').trim();
    const branchId = row.branch_id || DEFAULT_BRANCH_ID;

    return {
        id: row.id || null,
        user_id: row.user_id,
        staff_name: row.staff_name || '',
        staff_role: row.staff_role || '',
        branch_id: branchId,
        branch_name: getBranchName(branchDirectory, branchId),
        upi_id: upiId,
        upi_id_masked: maskUpiId(upiId),
        bank_account_holder: row.bank_account_holder || '',
        has_bank_account: Boolean(accountNumber),
        bank_account_number_masked: accountMasked,
        bank_ifsc: row.bank_ifsc || '',
        bank_name: row.bank_name || '',
        notes: row.notes || '',
        updated_at: row.updated_at || null,
        updated_by_name: row.updated_by_name || '',
    };
};

const isOwnerUser = (req) => String(req?.user?.role || '').trim().toUpperCase() === 'OWNER';

const getBranchFilterSql = (params, branchId, columnName) => {
    if (!branchId) return '';
    params.push(branchId);
    return ` AND ${columnName} = $${params.length}`;
};

const mapBranchRows = (rows = [], branchDirectory = [], columnName = 'branch_id') => rows.map((row) => {
    const branchId = row?.[columnName] || DEFAULT_BRANCH_ID;
    return {
        ...row,
        [columnName]: branchId,
        branch_name: getBranchName(branchDirectory, branchId),
    };
});

const serializePosProducts = async (products = [], branchDirectory = []) => {
    const bundleIds = products
        .filter((product) => normalizePosProductType(product.product_type) === 'BUNDLE')
        .map((product) => Number(product.id));

    const bundleItemMap = new Map();
    if (bundleIds.length > 0) {
        const bundleItems = await pool.query(
            `SELECT bi.bundle_product_id, bi.component_product_id, bi.quantity,
                    pp.name AS component_name, pp.stock_qty, pp.price, pp.cost_price, pp.track_stock
             FROM pos_bundle_items bi
             JOIN pos_products pp ON pp.id = bi.component_product_id AND pp.deleted_at IS NULL
             WHERE bi.bundle_product_id = ANY($1::int[])
             ORDER BY pp.name ASC`,
            [bundleIds]
        );
        for (const item of bundleItems.rows) {
            const list = bundleItemMap.get(Number(item.bundle_product_id)) || [];
            list.push({
                product_id: Number(item.component_product_id),
                name: item.component_name,
                quantity: Number(item.quantity || 1),
                stock_qty: Number(item.stock_qty || 0),
                price: Number(item.price || 0),
                cost_price: Number(item.cost_price || 0),
                track_stock: item.track_stock !== false,
            });
            bundleItemMap.set(Number(item.bundle_product_id), list);
        }
    }

    return mapBranchRows(products, branchDirectory).map((product) => {
        const productType = normalizePosProductType(product.product_type);
        const bundleItems = bundleItemMap.get(Number(product.id)) || [];
        const trackedComponents = bundleItems.filter((item) => item.track_stock);
        const computedBundleStock = trackedComponents.length > 0
            ? Math.min(...trackedComponents.map((item) => Math.floor(Number(item.stock_qty || 0) / Math.max(1, Number(item.quantity || 1)))))
            : 0;

        return {
            ...product,
            product_type: productType,
            track_stock: normalizePosTrackStock(productType, product.track_stock),
            stock_qty: productType === 'BUNDLE' ? computedBundleStock : Number(product.stock_qty || 0),
            bundle_items: bundleItems,
        };
    });
};

const loadScopedRecordBranch = async (db, tableName, recordId, gymId) => {
    const result = await db.query(
        `SELECT branch_id
         FROM ${tableName}
         WHERE id = $1 AND gym_id = $2
         LIMIT 1`,
        [recordId, gymId]
    );
    if (!result.rows.length) {
        return null;
    }
    return result.rows[0].branch_id || DEFAULT_BRANCH_ID;
};

const clearStoredPayrollDestinationLabels = async (db, gymIdValue, userId) => {
    await db.query(
        `UPDATE payroll_entries
         SET payout_destination_label = ''
         WHERE gym_id = $1 AND user_id = $2 AND COALESCE(payout_destination_label, '') <> ''`,
        [gymIdValue, userId]
    );
};

router.use(auth, saasMiddleware);
router.use(branchSchemaMiddleware);

// ═══════════════════════════════════════════════════════════
//   FINANCE OVERVIEW
// ═══════════════════════════════════════════════════════════
router.get('/overview', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const periodConfig = getFinancePeriodConfig(req.query.period, req.query.from, req.query.to);
        const periodStart = periodConfig.startAt ? periodConfig.startAt.toISOString() : null;
        const periodEnd = periodConfig.endAt ? periodConfig.endAt.toISOString() : null;
        const branchScope = await resolveBranchReadScope(pool, req);

        const cacheKey = buildCacheKey('finance', 'overview', gid, periodConfig.key, branchScope.branchId || 'all');
        const cached = await cacheGet(cacheKey);
        if (cached) return res.json(cached);

        const overviewParams = branchScope.branchId ? [gid, periodStart, periodEnd, branchScope.branchId] : [gid, periodStart, periodEnd];
        const overdueParams = branchScope.branchId ? [gid, branchScope.branchId] : [gid];
        const rootBranchFilter = branchScope.branchId ? ' AND branch_id = $4' : '';
        const paymentsBranchFilter = branchScope.branchId ? ' AND p.branch_id = $4' : '';
        const collectionsBranchFilter = branchScope.branchId ? ' AND pc.branch_id = $4' : '';
        const overdueBranchFilter = branchScope.branchId ? ' AND branch_id = $2' : '';
        const [revRes, expRes, payrollRes, posRes, pendingRes, cogsRes] = await Promise.all([
            pool.query(`WITH collection_totals AS (
                            SELECT
                                pc.payment_id,
                                COALESCE(SUM(pc.collected_amount), 0) AS collected_total
                            FROM payment_collections pc
                            JOIN payments p ON p.id = pc.payment_id AND p.deleted_at IS NULL
                            WHERE pc.gym_id = $1
                              ${collectionsBranchFilter}
                            GROUP BY pc.payment_id
                        ), initial_revenue AS (
                            SELECT COALESCE(SUM(GREATEST(COALESCE(p.amount_paid, 0) - COALESCE(ct.collected_total, 0), 0)), 0)::NUMERIC AS total
                            FROM payments p
                            LEFT JOIN collection_totals ct ON ct.payment_id = p.id
                            WHERE p.gym_id = $1
                              AND p.deleted_at IS NULL
                              ${paymentsBranchFilter}
                              AND ($2::timestamptz IS NULL OR p.payment_date >= $2::timestamptz)
                                AND ($3::timestamptz IS NULL OR p.payment_date < $3::timestamptz)
                        ), due_revenue AS (
                            SELECT COALESCE(SUM(pc.collected_amount), 0)::NUMERIC AS total
                            FROM payment_collections pc
                            JOIN payments p ON p.id = pc.payment_id
                            WHERE pc.gym_id = $1
                              AND p.deleted_at IS NULL
                              ${collectionsBranchFilter}
                              AND ($2::timestamptz IS NULL OR pc.created_at >= $2::timestamptz)
                                AND ($3::timestamptz IS NULL OR pc.created_at < $3::timestamptz)
                        )
                        SELECT COALESCE(SUM(amount_paid),0)::NUMERIC AS total_revenue,
                               COALESCE(SUM(amount_paid) FILTER (WHERE payment_date::date = CURRENT_DATE),0)::NUMERIC AS today_revenue,
                               COALESCE(SUM(amount_due),0)::NUMERIC AS total_pending,
                               COALESCE((SELECT total FROM initial_revenue), 0) + COALESCE((SELECT total FROM due_revenue), 0) AS period_revenue
                        FROM payments
                            WHERE gym_id=$1 AND deleted_at IS NULL${rootBranchFilter}`, overviewParams),
            pool.query(`SELECT COALESCE(SUM(amount),0)::NUMERIC AS total_expenses,
                        COALESCE(SUM(amount) FILTER (WHERE bill_date >= DATE_TRUNC('month', CURRENT_DATE)),0)::NUMERIC AS month_expenses,
                            COALESCE(SUM(amount) FILTER (WHERE ($2::timestamptz IS NULL OR bill_date::timestamptz >= $2::timestamptz)
                                                 AND ($3::timestamptz IS NULL OR bill_date::timestamptz < $3::timestamptz)),0)::NUMERIC AS period_expenses,
                        COUNT(*)::INTEGER AS expense_count
                            FROM expenses WHERE gym_id=$1 AND deleted_at IS NULL${rootBranchFilter}`, overviewParams),
            pool.query(`SELECT COALESCE(SUM(net_pay),0)::NUMERIC AS total_payroll,
                        COALESCE(SUM(net_pay) FILTER (WHERE status IN ('PENDING_APPROVAL', 'APPROVED')),0)::NUMERIC AS pending_payroll,
                            COALESCE(SUM(net_pay) FILTER (WHERE ($2::timestamptz IS NULL OR COALESCE(paid_at, created_at) >= $2::timestamptz)
                                                  AND ($3::timestamptz IS NULL OR COALESCE(paid_at, created_at) < $3::timestamptz)),0)::NUMERIC AS period_payroll,
                        COUNT(*) FILTER (WHERE status IN ('PENDING_APPROVAL', 'APPROVED'))::INTEGER AS pending_count
                            FROM payroll_entries WHERE gym_id=$1${rootBranchFilter}`, overviewParams),
            pool.query(`SELECT COALESCE(SUM(total_amount),0)::NUMERIC AS pos_revenue,
                        COALESCE(SUM(total_amount) FILTER (WHERE created_at::date = CURRENT_DATE),0)::NUMERIC AS pos_today,
                            COALESCE(SUM(total_amount) FILTER (WHERE ($2::timestamptz IS NULL OR created_at >= $2::timestamptz)
                                                     AND ($3::timestamptz IS NULL OR created_at < $3::timestamptz)),0)::NUMERIC AS period_revenue,
                        COUNT(*)::INTEGER AS pos_count
                            FROM pos_sales WHERE gym_id=$1${rootBranchFilter}`, overviewParams),
            pool.query(`SELECT COUNT(*)::INTEGER AS overdue_count,
                        COALESCE(SUM(amount_due),0)::NUMERIC AS overdue_amount
                        FROM payments WHERE gym_id=$1 AND deleted_at IS NULL AND amount_due > 0
                        AND payment_date < CURRENT_DATE - INTERVAL '7 days'${overdueBranchFilter}`, overdueParams),
            pool.query(`SELECT COALESCE(SUM(psi.quantity * COALESCE(pp.cost_price, 0)), 0)::NUMERIC AS period_cogs
                        FROM pos_sale_items psi
                        JOIN pos_sales ps ON ps.id = psi.sale_id AND ps.gym_id = $1 AND ps.voided_at IS NULL${rootBranchFilter}
                        LEFT JOIN pos_products pp ON pp.id = psi.product_id
                        WHERE ($2::timestamptz IS NULL OR ps.created_at >= $2::timestamptz)
                          AND ($3::timestamptz IS NULL OR ps.created_at < $3::timestamptz)`, overviewParams),
        ]);

        const revenue = revRes.rows[0] || {};
        const expenses = expRes.rows[0] || {};
        const payroll = payrollRes.rows[0] || {};
        const pos = posRes.rows[0] || {};
        const posCogs = cogsRes.rows[0] || {};

        const periodExpenses = Number(expenses.period_expenses || 0);
        const periodPayroll = Number(payroll.period_payroll || 0);
        const periodPosCogs = Number(posCogs.period_cogs || 0);
        const periodIncome = Number(revenue.period_revenue || 0) + Number(pos.period_revenue || 0);
        const periodOutflows = periodExpenses + periodPayroll + periodPosCogs;
        const periodProfit = periodIncome - periodOutflows;

        const financeResponse = {
            revenue,
            expenses,
            payroll,
            pos,
            overdue: pendingRes.rows[0],
            summary: {
                period_key: periodConfig.key,
                period_label: periodConfig.label,
                period_income: periodIncome,
                period_outflows: periodOutflows,
                period_profit: periodProfit,
                period_expenses: periodExpenses,
                period_payroll: periodPayroll,
                period_pos_cogs: periodPosCogs,
            },
        };

        await cacheSet(cacheKey, financeResponse, FINANCE_OVERVIEW_TTL);
        return res.json(financeResponse);
    } catch (err) {
        console.error('FINANCE OVERVIEW:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   EXPENSES CRUD
// ═══════════════════════════════════════════════════════════
router.get('/expenses', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const params = [gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'e.branch_id');
        const result = await pool.query(
            `SELECT e.*, u.full_name AS created_by_name FROM expenses e
             LEFT JOIN users u ON u.id = e.created_by
             WHERE e.gym_id=$1 AND e.deleted_at IS NULL${branchFilter}
             ORDER BY e.bill_date DESC, e.id DESC`, params);
        return res.json(mapBranchRows(result.rows, branchScope.branchDirectory));
    } catch (err) {
        console.error('EXPENSES LIST:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.post('/expenses', requirePermission('payments:write'), expenseBody, async (req, res) => {
    try {
        const gid = gymId(req);
        const expense = normalizeExpenseInput(req.body || {});
        const branchScope = await resolveBranchWriteScope(pool, req, req.body?.branch_id);
        const result = await pool.query(
            `INSERT INTO expenses (gym_id, category, vendor, description, amount, bill_date, payment_mode, is_recurring, recurrence_rule, branch_id, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [gid, expense.category, expense.vendor, expense.description,
             expense.amount, expense.billDate, expense.paymentMode,
             expense.isRecurring, expense.recurrenceRule, branchScope.branchId, req.user.id]);
        return res.status(201).json({
            ...result.rows[0],
            branch_id: branchScope.branchId,
            branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
        });
    } catch (err) {
        if (isValidationError(err)) return res.status(err.statusCode).json({ error: err.message });
        console.error('EXPENSE CREATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.put('/expenses/:id', requirePermission('payments:write'), expenseBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const expense = normalizeExpenseInput(req.body || {});
        const existingBranchId = await loadScopedRecordBranch(pool, 'expenses', id, gid);
        if (!existingBranchId) return res.status(404).json({ error: 'Not found.' });
        const branchScope = await resolveBranchWriteScope(pool, req, req.body?.branch_id === undefined ? existingBranchId : req.body?.branch_id);
        const result = await pool.query(
            `UPDATE expenses SET category=$1, vendor=$2, description=$3, amount=$4, bill_date=$5,
             payment_mode=$6, is_recurring=$7, recurrence_rule=$8, branch_id=$9
             WHERE id=$10 AND gym_id=$11 AND deleted_at IS NULL RETURNING *`,
            [expense.category, expense.vendor, expense.description,
             expense.amount, expense.billDate, expense.paymentMode,
             expense.isRecurring, expense.recurrenceRule, branchScope.branchId, id, gid]);
        if (!result.rows.length) return res.status(404).json({ error: 'Not found.' });
        return res.json({
            ...result.rows[0],
            branch_id: branchScope.branchId,
            branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
        });
    } catch (err) {
        if (isValidationError(err)) return res.status(err.statusCode).json({ error: err.message });
        console.error('EXPENSE UPDATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.delete('/expenses/:id', requirePermission('payments:write'), optionalBranchBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const branchScope = await resolveBranchReadScope(pool, req, await loadScopedRecordBranch(pool, 'expenses', id, gid));
        const params = [id, gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'branch_id');
        const result = await pool.query(`UPDATE expenses SET deleted_at=NOW() WHERE id=$1 AND gym_id=$2${branchFilter} RETURNING id`, params);
        if (!result.rows.length) return res.status(404).json({ error: 'Not found.' });
        return res.json({ message: 'Expense deleted.' });
    } catch (err) {
        console.error('EXPENSE DELETE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   PAYROLL PAYOUT SETUP
// ═══════════════════════════════════════════════════════════
router.get('/payroll/payout-settings', requirePermission('payments:read'), async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can view payroll payout settings.' });
        }

        const gid = gymId(req);
        const result = await pool.query(
            `SELECT pps.*, updated_user.full_name AS updated_by_name
             FROM payroll_payout_settings pps
             LEFT JOIN users updated_user ON updated_user.id = pps.updated_by
             WHERE pps.gym_id = $1
             LIMIT 1`,
            [gid]
        );

        return res.json(serializePayrollPayoutSettings(result.rows[0] || {}));
    } catch (err) {
        console.error('PAYROLL PAYOUT SETTINGS FETCH:', err.message);
        return res.status(500).json({ error: 'Failed' });
    }
});

router.put('/payroll/payout-settings', requirePermission('payments:write'), payrollPayoutSettingsBody, async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can update payroll payout settings.' });
        }

        const gid = gymId(req);
        const defaultOnlineChannel = normalizePayrollOnlineChannel(req.body?.default_online_channel, { defaultValue: 'UPI' });
        const payoutNotePrefix = ensureTrimmedString(req.body?.payout_note_prefix, {
            field: 'payout_note_prefix',
            max: 120,
            defaultValue: 'Salary',
        }) || 'Salary';
        const allowCashPayouts = req.body?.allow_cash_payouts !== false;
        const allowManualBankTransfer = req.body?.allow_manual_bank_transfer !== false;

        if (defaultOnlineChannel === 'BANK_TRANSFER' && !allowManualBankTransfer) {
            return res.status(400).json({ error: 'Enable manual bank transfer if it is the default online payout channel.' });
        }

        const result = await pool.query(
            `INSERT INTO payroll_payout_settings (gym_id, default_online_channel, payout_note_prefix, allow_cash_payouts, allow_manual_bank_transfer, updated_by, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, NOW())
             ON CONFLICT (gym_id)
             DO UPDATE SET default_online_channel = $2,
                           payout_note_prefix = $3,
                           allow_cash_payouts = $4,
                           allow_manual_bank_transfer = $5,
                           updated_by = $6,
                           updated_at = NOW()
             RETURNING *`,
            [gid, defaultOnlineChannel, payoutNotePrefix, allowCashPayouts, allowManualBankTransfer, req.user.id]
        );

        return res.json(serializePayrollPayoutSettings({
            ...result.rows[0],
            updated_by_name: req.user.full_name || '',
        }));
    } catch (err) {
        console.error('PAYROLL PAYOUT SETTINGS SAVE:', err.message);
        if (isValidationError(err)) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.get('/payroll/staff-destinations', requirePermission('payments:read'), async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can view payroll staff destinations.' });
        }

        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const params = [gid, DEFAULT_BRANCH_ID];
        let branchFilter = '';

        if (branchScope.branchId) {
            params.push(branchScope.branchId);
            branchFilter = ` AND COALESCE(u.branch_id, $2) = $${params.length}`;
        }

        const result = await pool.query(
            `SELECT psd.*, u.id AS user_id, u.full_name AS staff_name, u.staff_role,
                    COALESCE(u.branch_id, $2) AS branch_id,
                    updated_user.full_name AS updated_by_name
             FROM users u
             LEFT JOIN payroll_staff_destinations psd ON psd.user_id = u.id AND psd.gym_id = u.gym_id
             LEFT JOIN users updated_user ON updated_user.id = psd.updated_by
             WHERE u.gym_id = $1
               AND UPPER(COALESCE(u.role, '')) <> 'OWNER'${branchFilter}
             ORDER BY u.full_name ASC`,
            params
        );

        return res.json(result.rows.map((row) => serializePayrollStaffDestination(row, branchScope.branchDirectory)));
    } catch (err) {
        console.error('PAYROLL STAFF DESTINATIONS FETCH:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.put('/payroll/staff-destinations/:userId', requirePermission('payments:write'), payrollStaffDestinationBody, async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can update payroll staff destinations.' });
        }

        const gid = gymId(req);
        const userId = posInt(req.body?.user_id || req.params.userId);
        if (!userId) {
            return res.status(400).json({ error: 'Invalid staff member.' });
        }

        const staffResult = await pool.query(
            `SELECT id, full_name, role, staff_role, COALESCE(branch_id, $3) AS branch_id
             FROM users
             WHERE id = $1 AND gym_id = $2
             LIMIT 1`,
            [userId, gid, DEFAULT_BRANCH_ID]
        );
        const staff = staffResult.rows[0];
        if (!staff || String(staff.role || '').trim().toUpperCase() === 'OWNER') {
            return res.status(404).json({ error: 'Staff member not found.' });
        }

        const branchScope = await resolveBranchWriteScope(pool, req, staff.branch_id || DEFAULT_BRANCH_ID);
        const removeDestination = Boolean(req.body?.remove_destination);

        if (removeDestination) {
            await pool.query(
                `DELETE FROM payroll_staff_destinations
                 WHERE gym_id = $1 AND user_id = $2`,
                [gid, userId]
            );
            await clearStoredPayrollDestinationLabels(pool, gid, userId);

            return res.json(serializePayrollStaffDestination({
                user_id: userId,
                staff_name: staff.full_name,
                staff_role: staff.staff_role,
                branch_id: branchScope.branchId,
            }, branchScope.branchDirectory));
        }

        const existingResult = await pool.query(
            `SELECT *
             FROM payroll_staff_destinations
             WHERE gym_id = $1 AND user_id = $2
             LIMIT 1`,
            [gid, userId]
        );
        const existing = existingResult.rows[0] || {};

        const clearBankAccount = Boolean(req.body?.clear_bank_account);
        const normalizedUpiId = hasOwn(req.body, 'upi_id')
            ? normalizePayrollUpiId(req.body?.upi_id, { defaultValue: '' })
            : undefined;
        const normalizedBankAccountHolder = hasOwn(req.body, 'bank_account_holder')
            ? ensureTrimmedString(req.body?.bank_account_holder, { field: 'bank_account_holder', max: 120 })
            : undefined;
        const normalizedBankIfsc = hasOwn(req.body, 'bank_ifsc')
            ? normalizePayrollIfscCode(req.body?.bank_ifsc, { defaultValue: '' })
            : undefined;
        const normalizedBankName = hasOwn(req.body, 'bank_name')
            ? ensureTrimmedString(req.body?.bank_name, { field: 'bank_name', max: 120 })
            : undefined;
        const normalizedNotes = hasOwn(req.body, 'notes')
            ? ensureTrimmedString(req.body?.notes, { field: 'notes', max: 500 })
            : undefined;
        const rawBankAccountNumber = hasOwn(req.body, 'bank_account_number')
            ? String(req.body?.bank_account_number || '').trim()
            : null;

        const hasExistingBankAccount = Boolean(existing.bank_account_number_enc);
        const bankMetadataWillChange = !clearBankAccount && hasExistingBankAccount && (
            (normalizedBankAccountHolder !== undefined && normalizedBankAccountHolder !== String(existing.bank_account_holder || ''))
            || (normalizedBankIfsc !== undefined && normalizedBankIfsc !== String(existing.bank_ifsc || ''))
            || (normalizedBankName !== undefined && normalizedBankName !== String(existing.bank_name || ''))
        );

        if (bankMetadataWillChange && !rawBankAccountNumber) {
            throw new ValidationError('Enter the full replacement bank account number when editing bank details, or remove the bank route first.');
        }

        const nextUpiId = normalizedUpiId !== undefined
            ? normalizedUpiId
            : String(existing.upi_id || '');
        const nextBankAccountHolder = clearBankAccount
            ? ''
            : (normalizedBankAccountHolder !== undefined
                ? normalizedBankAccountHolder
                : String(existing.bank_account_holder || ''));
        const nextBankIfsc = clearBankAccount
            ? ''
            : (normalizedBankIfsc !== undefined
                ? normalizedBankIfsc
                : String(existing.bank_ifsc || ''));
        const nextBankName = clearBankAccount
            ? ''
            : (normalizedBankName !== undefined
                ? normalizedBankName
                : String(existing.bank_name || ''));
        const nextNotes = normalizedNotes !== undefined
            ? normalizedNotes
            : String(existing.notes || '');

        let nextBankAccountNumberEnc = clearBankAccount ? '' : String(existing.bank_account_number_enc || '');
        if (!clearBankAccount && rawBankAccountNumber !== null) {
            nextBankAccountNumberEnc = rawBankAccountNumber
                ? encryptSecret(normalizePayrollBankAccountNumber(rawBankAccountNumber, { required: true }))
                : '';
        }

        if (!nextUpiId && !nextBankAccountHolder && !nextBankAccountNumberEnc && !nextBankIfsc && !nextBankName && !nextNotes) {
            await pool.query(
                `DELETE FROM payroll_staff_destinations
                 WHERE gym_id = $1 AND user_id = $2`,
                [gid, userId]
            );
            await clearStoredPayrollDestinationLabels(pool, gid, userId);

            return res.json(serializePayrollStaffDestination({
                user_id: userId,
                staff_name: staff.full_name,
                staff_role: staff.staff_role,
                branch_id: branchScope.branchId,
            }, branchScope.branchDirectory));
        }

        const result = await pool.query(
            `INSERT INTO payroll_staff_destinations (gym_id, user_id, upi_id, bank_account_holder, bank_account_number_enc, bank_ifsc, bank_name, notes, updated_by, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
             ON CONFLICT (gym_id, user_id)
             DO UPDATE SET upi_id = $3,
                           bank_account_holder = $4,
                           bank_account_number_enc = $5,
                           bank_ifsc = $6,
                           bank_name = $7,
                           notes = $8,
                           updated_by = $9,
                           updated_at = NOW()
             RETURNING *`,
            [gid, userId, nextUpiId, nextBankAccountHolder, nextBankAccountNumberEnc, nextBankIfsc, nextBankName, nextNotes, req.user.id]
        );

        await clearStoredPayrollDestinationLabels(pool, gid, userId);

        return res.json(serializePayrollStaffDestination({
            ...result.rows[0],
            staff_name: staff.full_name,
            staff_role: staff.staff_role,
            branch_id: branchScope.branchId,
            updated_by_name: req.user.full_name || '',
        }, branchScope.branchDirectory));
    } catch (err) {
        console.error('PAYROLL STAFF DESTINATIONS SAVE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        if (isValidationError(err)) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.delete('/payroll/staff-destinations/:userId', requirePermission('payments:write'), emptyFinanceBody, async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can remove payroll staff destinations.' });
        }

        const gid = gymId(req);
        const userId = posInt(req.params.userId);
        if (!userId) {
            return res.status(400).json({ error: 'Invalid staff member.' });
        }

        const staffResult = await pool.query(
            `SELECT id, full_name, role, staff_role, COALESCE(branch_id, $3) AS branch_id
             FROM users
             WHERE id = $1 AND gym_id = $2
             LIMIT 1`,
            [userId, gid, DEFAULT_BRANCH_ID]
        );
        const staff = staffResult.rows[0];
        if (!staff || String(staff.role || '').trim().toUpperCase() === 'OWNER') {
            return res.status(404).json({ error: 'Staff member not found.' });
        }

        const branchScope = await resolveBranchWriteScope(pool, req, staff.branch_id || DEFAULT_BRANCH_ID);
        await pool.query(
            `DELETE FROM payroll_staff_destinations
             WHERE gym_id = $1 AND user_id = $2`,
            [gid, userId]
        );
        await clearStoredPayrollDestinationLabels(pool, gid, userId);

        return res.json(serializePayrollStaffDestination({
            user_id: userId,
            staff_name: staff.full_name,
            staff_role: staff.staff_role,
            branch_id: branchScope.branchId,
        }, branchScope.branchDirectory));
    } catch (err) {
        console.error('PAYROLL STAFF DESTINATIONS DELETE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   PAYROLL CRUD
// ═══════════════════════════════════════════════════════════
router.get('/payroll', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const params = [gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'pe.branch_id');
        const result = await pool.query(
            `SELECT pe.*, u.full_name AS staff_name, u.staff_role,
                    COALESCE(u.branch_id, pe.branch_id, $${params.length + 1}) AS staff_branch_id,
                    created_by_user.full_name AS created_by_name,
                    approved_by_user.full_name AS approved_by_name,
                    paid_by_user.full_name AS paid_by_name
             FROM payroll_entries pe
             LEFT JOIN users u ON u.id = pe.user_id
             LEFT JOIN users created_by_user ON created_by_user.id = pe.created_by
             LEFT JOIN users approved_by_user ON approved_by_user.id = pe.approved_by
             LEFT JOIN users paid_by_user ON paid_by_user.id = pe.paid_by
             WHERE pe.gym_id=$1${branchFilter}
             ORDER BY CASE pe.status
                        WHEN 'PENDING_APPROVAL' THEN 0
                        WHEN 'APPROVED' THEN 1
                        WHEN 'PAID' THEN 2
                        WHEN 'REJECTED' THEN 3
                        ELSE 4
                      END,
                      pe.created_at DESC`,
            [...params, DEFAULT_BRANCH_ID]
        );
        return res.json(result.rows.map((row) => ({
            ...row,
            branch_id: row.branch_id || DEFAULT_BRANCH_ID,
            branch_name: getBranchName(branchScope.branchDirectory, row.branch_id || DEFAULT_BRANCH_ID),
            staff_branch_id: row.staff_branch_id || row.branch_id || DEFAULT_BRANCH_ID,
            staff_branch_name: getBranchName(branchScope.branchDirectory, row.staff_branch_id || row.branch_id || DEFAULT_BRANCH_ID),
        })));
    } catch (err) {
        console.error('PAYROLL LIST:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.post('/payroll', requirePermission('payments:write'), payrollCreateBody, async (req, res) => {
    try {
        const gid = gymId(req);
        const { user_id, pay_period, base_pay, commission, deductions, notes } = req.body || {};
        const uid = posInt(user_id);
        if (!uid) return res.status(400).json({ error: 'user_id is required.' });
        const staffResult = await pool.query(
            `SELECT id, role, COALESCE(branch_id, $3) AS branch_id
             FROM users
             WHERE id = $1 AND gym_id = $2
             LIMIT 1`,
            [uid, gid, DEFAULT_BRANCH_ID]
        );
        const staff = staffResult.rows[0];
        if (!staff) return res.status(404).json({ error: 'Staff member not found.' });
        if (String(staff.role || '').trim().toUpperCase() === 'OWNER') {
            return res.status(400).json({ error: 'Owner payroll entries should not be created here.' });
        }

        const branchScope = await resolveBranchWriteScope(pool, req, staff.branch_id);
        const normalizedPayPeriod = ensureTrimmedString(pay_period, { field: 'pay_period', required: true, max: 30 });
        const normalizedBasePay = ensureNumber(base_pay, { field: 'base_pay', required: true, min: 0 });
        const normalizedCommission = ensureNumber(commission, { field: 'commission', min: 0, defaultValue: 0 });
        const normalizedDeductions = ensureNumber(deductions, { field: 'deductions', min: 0, defaultValue: 0 });
        const normalizedNotes = ensureTrimmedString(notes, { field: 'notes', max: 1000 });
        const net = normalizedBasePay + normalizedCommission - normalizedDeductions;
        if (net < 0) {
            return res.status(400).json({ error: 'Net pay cannot be negative.' });
        }

        const result = await pool.query(
            `INSERT INTO payroll_entries (gym_id, user_id, pay_period, base_pay, commission, deductions, net_pay, notes, status, branch_id, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [gid, uid, normalizedPayPeriod, normalizedBasePay, normalizedCommission, normalizedDeductions, net, normalizedNotes, 'PENDING_APPROVAL', branchScope.branchId, req.user.id]);
        return res.status(201).json({
            ...result.rows[0],
            branch_id: branchScope.branchId,
            branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
        });
    } catch (err) {
        console.error('PAYROLL CREATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        if (isValidationError(err)) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.put('/payroll/:id', requirePermission('payments:write'), payrollUpdateBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const existingResult = await pool.query(
            `SELECT id, status, branch_id, user_id, base_pay, commission, deductions, notes,
                    payout_mode, payout_channel, payout_destination_label, payout_reference
             FROM payroll_entries
             WHERE id = $1 AND gym_id = $2
             LIMIT 1`,
            [id, gid]
        );
        const existing = existingResult.rows[0];
        if (!existing) return res.status(404).json({ error: 'Not found.' });
        const { base_pay, commission, deductions, notes } = req.body || {};
        const branchScope = await resolveBranchWriteScope(pool, req, existing.branch_id || DEFAULT_BRANCH_ID);
        const nextStatus = normalizePayrollStatus(req.body?.status, existing.status || 'PENDING_APPROVAL');
        if (!isOwnerUser(req) && nextStatus !== String(existing.status || '').trim().toUpperCase()) {
            return res.status(403).json({ error: 'Only owners can approve, reject, or settle payroll.' });
        }
        if (nextStatus === 'PAID' && !['APPROVED', 'PAID'].includes(String(existing.status || '').trim().toUpperCase())) {
            return res.status(400).json({ error: 'Approve payroll before marking it as paid.' });
        }

        const normalizedBasePay = ensureNumber(base_pay, {
            field: 'base_pay',
            min: 0,
            defaultValue: Number(existing.base_pay ?? 0),
        });
        const normalizedCommission = ensureNumber(commission, {
            field: 'commission',
            min: 0,
            defaultValue: Number(existing.commission ?? 0),
        });
        const normalizedDeductions = ensureNumber(deductions, {
            field: 'deductions',
            min: 0,
            defaultValue: Number(existing.deductions ?? 0),
        });
        const normalizedNotes = ensureTrimmedString(notes, {
            field: 'notes',
            max: 1000,
            defaultValue: existing.notes || '',
        });
        const net = normalizedBasePay + normalizedCommission - normalizedDeductions;
        if (net < 0) {
            return res.status(400).json({ error: 'Net pay cannot be negative.' });
        }

        const rejectionReason = nextStatus === 'REJECTED'
            ? ensureTrimmedString(req.body?.rejection_reason, { field: 'rejection_reason', required: true, min: 2, max: 500 })
            : '';
        const payoutMode = nextStatus === 'PAID'
            ? normalizePayrollPayoutMode(req.body?.payout_mode, { required: true, defaultValue: 'ONLINE' })
            : '';
        const payoutChannel = nextStatus === 'PAID'
            ? normalizePayrollPayoutChannel(req.body?.payout_channel, {
                required: true,
                defaultValue: payoutMode === 'Cash' ? 'CASH' : 'UPI_INTENT',
            })
            : '';
        if (nextStatus === 'PAID' && payoutMode === 'Cash' && payoutChannel !== 'CASH') {
            return res.status(400).json({ error: 'Cash payroll payouts must use the cash channel.' });
        }
        if (nextStatus === 'PAID' && payoutMode === 'Online' && payoutChannel === 'CASH') {
            return res.status(400).json({ error: 'Online payroll payouts must use an online payroll channel.' });
        }
        const payoutDestinationLabel = nextStatus === 'PAID'
            ? ensureTrimmedString(req.body?.payout_destination_label, {
                field: 'payout_destination_label',
                required: payoutChannel !== 'CASH',
                max: 160,
            })
            : '';
        let payoutReference = nextStatus === 'PAID'
            ? ensureTrimmedString(req.body?.payout_reference, {
                field: 'payout_reference',
                required: payoutChannel === 'BANK_TRANSFER',
                max: 120,
            })
            : '';
        if (nextStatus === 'PAID' && payoutChannel === 'UPI_INTENT' && !payoutReference) {
            payoutReference = buildGeneratedPayrollReference(id, 'UPI');
        }
        const payoutNotes = nextStatus === 'PAID'
            ? ensureTrimmedString(req.body?.payout_notes, { field: 'payout_notes', max: 1000 })
            : '';
        const shouldMarkApproved = ['APPROVED', 'PAID'].includes(nextStatus);
        const shouldClearApproval = nextStatus === 'REJECTED';
        const shouldMarkPaid = nextStatus === 'PAID';

        const result = await pool.query(
            `UPDATE payroll_entries
             SET base_pay = $1,
                 commission = $2,
                 deductions = $3,
                 net_pay = $4,
                 notes = $5,
                 status = $6,
                 approved_at = CASE
                          WHEN $7 THEN COALESCE(approved_at, NOW())
                          WHEN $8 THEN NULL
                    ELSE approved_at
                 END,
                 approved_by = CASE
                          WHEN $7 THEN COALESCE(approved_by, $9)
                          WHEN $8 THEN NULL
                    ELSE approved_by
                 END,
                 paid_at = CASE
                          WHEN $10 THEN COALESCE(paid_at, NOW())
                    ELSE NULL
                 END,
                 paid_by = CASE
                          WHEN $10 THEN $9
                    ELSE NULL
                 END,
                      payout_mode = CASE WHEN $10 THEN $11 ELSE '' END,
                      payout_channel = CASE WHEN $10 THEN $12 ELSE '' END,
                      payout_destination_label = CASE WHEN $10 THEN $13 ELSE '' END,
                      payout_reference = CASE WHEN $10 THEN $14 ELSE '' END,
                      payout_notes = CASE WHEN $10 THEN $15 ELSE '' END,
                      rejection_reason = CASE WHEN $8 THEN $16 ELSE '' END
                 WHERE id = $17 AND gym_id = $18
             RETURNING *`,
                [normalizedBasePay, normalizedCommission, normalizedDeductions, net, normalizedNotes,
                 nextStatus, shouldMarkApproved, shouldClearApproval, req.user.id, shouldMarkPaid,
                 payoutMode, payoutChannel, payoutDestinationLabel, payoutReference, payoutNotes, rejectionReason, id, gid]);
        return res.json({
            ...result.rows[0],
            branch_id: existing.branch_id || DEFAULT_BRANCH_ID,
            branch_name: getBranchName(branchScope.branchDirectory, existing.branch_id || DEFAULT_BRANCH_ID),
        });
    } catch (err) {
        console.error('PAYROLL UPDATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        if (isValidationError(err)) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.delete('/payroll/:id', requirePermission('payments:write'), emptyFinanceBody, async (req, res) => {
    try {
        if (!isOwnerUser(req)) {
            return res.status(403).json({ error: 'Only owners can delete payroll entries.' });
        }

        const gid = gymId(req);
        const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });

        const existingResult = await pool.query(
            `SELECT id, branch_id
             FROM payroll_entries
             WHERE id = $1 AND gym_id = $2
             LIMIT 1`,
            [id, gid]
        );
        const existing = existingResult.rows[0];
        if (!existing) {
            return res.status(404).json({ error: 'Payroll entry not found.' });
        }

        await resolveBranchWriteScope(pool, req, existing.branch_id || DEFAULT_BRANCH_ID);

        await pool.query(
            `DELETE FROM payroll_entries
             WHERE id = $1 AND gym_id = $2`,
            [id, gid]
        );

        return res.json({ message: 'Payroll entry deleted.' });
    } catch (err) {
        console.error('PAYROLL DELETE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   PAYROLL AUTO-CONFIG
// ═══════════════════════════════════════════════════════════
router.get('/payroll/auto-config', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = req.user.gym_id;
        const result = await pool.query(
            `SELECT pac.*, u.full_name AS staff_name, u.staff_role
             FROM payroll_auto_config pac
             JOIN users u ON u.id = pac.user_id AND u.gym_id = $1
             WHERE pac.gym_id = $1
             ORDER BY u.full_name`,
            [gid]
        );
        return res.json(result.rows);
    } catch (err) {
        console.error('PAYROLL AUTO-CONFIG LIST:', err.message);
        return res.status(500).json({ error: 'Failed' });
    }
});

router.put('/payroll/auto-config/:userId', requirePermission('payments:write'), payrollAutoConfigBody, async (req, res) => {
    try {
        const gid = req.user.gym_id;
        const userId = parseInt(req.body.user_id || req.params.userId, 10);
        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({ error: 'Invalid staff member.' });
        }

        const staffCheck = await pool.query(
            'SELECT id FROM users WHERE id = $1 AND gym_id = $2 AND role != $3',
            [userId, gid, 'OWNER']
        );
        if (staffCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Staff member not found.' });
        }

        const basePay = Math.max(0, parseFloat(req.body.base_pay) || 0);
        const autoEnabled = Boolean(req.body.auto_enabled);
        const payDay = Math.min(28, Math.max(1, parseInt(req.body.pay_day, 10) || 1));

        const result = await pool.query(
            `INSERT INTO payroll_auto_config (gym_id, user_id, base_pay, auto_enabled, pay_day, updated_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (gym_id, user_id)
             DO UPDATE SET base_pay = $3, auto_enabled = $4, pay_day = $5, updated_at = NOW()
             RETURNING *`,
            [gid, userId, basePay, autoEnabled, payDay]
        );
        return res.json(result.rows[0]);
    } catch (err) {
        console.error('PAYROLL AUTO-CONFIG UPSERT:', err.message);
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   POS: Products
// ═══════════════════════════════════════════════════════════
router.get('/pos/products', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const params = [gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'branch_id');
        const result = await pool.query(
            `SELECT id, name, category, price, cost_price, stock_qty, product_type, track_stock, low_stock_threshold, branch_id
             FROM pos_products
             WHERE gym_id=$1 AND deleted_at IS NULL${branchFilter}
             ORDER BY name ASC`, params);
        return res.json(await serializePosProducts(result.rows, branchScope.branchDirectory));
    } catch (err) {
        console.error('POS PRODUCTS:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.post('/pos/products', requirePermission('payments:write'), posProductBody, async (req, res) => {
    const client = await pool.connect();
    try {
        const gid = gymId(req);
        const { name, category, price, cost_price, stock_qty, low_stock_threshold, sku } = req.body || {};
        if (!name || !price) return res.status(400).json({ error: 'name and price required.' });
        const branchScope = await resolveBranchWriteScope(pool, req, req.body?.branch_id);
        const productType = normalizePosProductType(req.body?.product_type);
        const trackStock = normalizePosTrackStock(productType, req.body?.track_stock);
        const bundleItems = normalizeBundleItems(req.body?.bundle_items);
        if (productType === 'BUNDLE' && bundleItems.length === 0) {
            return res.status(400).json({ error: 'Bundle products need at least one component.' });
        }

        let normalizedCostPrice = Number(cost_price || 0);
        if (productType === 'BUNDLE') {
            const componentIds = bundleItems.map((item) => item.product_id);
            const componentRes = await client.query(
                `SELECT id, cost_price
                 FROM pos_products
                 WHERE id = ANY($1::int[]) AND gym_id = $2 AND branch_id = $3 AND deleted_at IS NULL AND COALESCE(product_type, 'SINGLE') <> 'BUNDLE'`,
                [componentIds, gid, branchScope.branchId]
            );
            if (componentRes.rows.length !== componentIds.length) {
                return res.status(400).json({ error: 'Bundle components must be active products in the same branch.' });
            }
            if (!normalizedCostPrice) {
                const costs = new Map(componentRes.rows.map((item) => [Number(item.id), Number(item.cost_price || 0)]));
                normalizedCostPrice = bundleItems.reduce((sum, item) => sum + ((costs.get(item.product_id) || 0) * item.quantity), 0);
            }
        }

        await client.query('BEGIN');
        const result = await client.query(
            `INSERT INTO pos_products (gym_id, name, category, price, cost_price, stock_qty, product_type, track_stock, low_stock_threshold, sku, branch_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [gid, String(name).trim(), String(category||'General').trim(), Number(price), normalizedCostPrice,
             trackStock ? Number(stock_qty||0) : 0, productType, trackStock, Number(low_stock_threshold||5), String(sku||'').trim(), branchScope.branchId]);

        if (productType === 'BUNDLE') {
            for (const item of bundleItems) {
                await client.query(
                    `INSERT INTO pos_bundle_items (gym_id, bundle_product_id, component_product_id, quantity)
                     VALUES ($1, $2, $3, $4)`,
                    [gid, result.rows[0].id, item.product_id, item.quantity]
                );
            }
        }

        // Auto-log a POS Purchase expense when stock is bought
        const cp = Number(cost_price || 0);
        const sq = trackStock ? Number(stock_qty || 0) : 0;
        if (productType === 'SINGLE' && cp > 0 && sq > 0) {
            const totalCost = Math.round(cp * sq * 100) / 100;
            const productName = String(name).trim();
            await client.query(
                `INSERT INTO expenses (gym_id, category, vendor, description, amount, bill_date, payment_mode, branch_id, created_by)
                 VALUES ($1, 'POS Purchase', 'Inventory', $2, $3, CURRENT_DATE, 'Cash', $4, $5)`,
                [gid, `Stock purchase: ${productName} (${sq} units @ ₹${cp})`, totalCost, branchScope.branchId, req.user.id]
            );
        }

        await client.query('COMMIT');

        return res.status(201).json({
            ...result.rows[0],
            branch_id: branchScope.branchId,
            branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('POS PRODUCT CREATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    } finally {
        client.release();
    }
});

router.put('/pos/products/:id', requirePermission('payments:write'), posProductUpdateBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const { name, category, price, cost_price, stock_qty, low_stock_threshold, sku, is_active } = req.body || {};
        const existingBranchId = await loadScopedRecordBranch(pool, 'pos_products', id, gid);
        if (!existingBranchId) return res.status(404).json({ error: 'Not found.' });

        // Fetch old quantities before update to detect restock
        const oldProductRes = await pool.query(
            `SELECT stock_qty, cost_price, product_type, track_stock FROM pos_products WHERE id=$1 AND gym_id=$2 AND deleted_at IS NULL`,
            [id, gid]);
        const oldProduct = oldProductRes.rows[0] || {};

        const branchScope = await resolveBranchWriteScope(pool, req, req.body?.branch_id === undefined ? existingBranchId : req.body?.branch_id);
        const productType = normalizePosProductType(req.body?.product_type || oldProduct.product_type);
        const trackStock = normalizePosTrackStock(productType, req.body?.track_stock ?? oldProduct.track_stock);
        const bundleItems = normalizeBundleItems(req.body?.bundle_items);
        if (productType === 'BUNDLE' && bundleItems.length === 0) {
            return res.status(400).json({ error: 'Bundle products need at least one component.' });
        }

        let normalizedCostPrice = Number(cost_price||0);
        if (productType === 'BUNDLE') {
            const componentIds = bundleItems.filter((item) => item.product_id !== id).map((item) => item.product_id);
            const componentRes = await pool.query(
                `SELECT id, cost_price
                 FROM pos_products
                 WHERE id = ANY($1::int[]) AND gym_id = $2 AND branch_id = $3 AND deleted_at IS NULL AND id <> $4 AND COALESCE(product_type, 'SINGLE') <> 'BUNDLE'`,
                [componentIds, gid, branchScope.branchId, id]
            );
            if (componentRes.rows.length !== componentIds.length) {
                return res.status(400).json({ error: 'Bundle components must be active non-bundle products in the same branch.' });
            }
            if (!normalizedCostPrice) {
                const costs = new Map(componentRes.rows.map((item) => [Number(item.id), Number(item.cost_price || 0)]));
                normalizedCostPrice = bundleItems.reduce((sum, item) => sum + ((costs.get(item.product_id) || 0) * item.quantity), 0);
            }
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await client.query(
                `UPDATE pos_products SET name=$1, category=$2, price=$3, cost_price=$4, stock_qty=$5, product_type=$6, track_stock=$7,
                 low_stock_threshold=$8, sku=$9, is_active=$10, branch_id=$11 WHERE id=$12 AND gym_id=$13 AND deleted_at IS NULL RETURNING *`,
                [String(name||'').trim(), String(category||'General').trim(), Number(price||0), normalizedCostPrice,
                 trackStock ? Number(stock_qty||0) : 0, productType, trackStock, Number(low_stock_threshold||5), String(sku||'').trim(),
                 typeof is_active === 'boolean' ? is_active : true, branchScope.branchId, id, gid]);
            if (!result.rows.length) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Not found.' });
            }

            await client.query('DELETE FROM pos_bundle_items WHERE gym_id=$1 AND bundle_product_id=$2', [gid, id]);
            if (productType === 'BUNDLE') {
                for (const item of bundleItems) {
                    await client.query(
                        `INSERT INTO pos_bundle_items (gym_id, bundle_product_id, component_product_id, quantity)
                         VALUES ($1, $2, $3, $4)`,
                        [gid, id, item.product_id, item.quantity]
                    );
                }
            }

            // Auto-log expense if stock was increased (restock)
            const additionalQty = trackStock ? Number(stock_qty || 0) - Number(oldProduct.stock_qty || 0) : 0;
            const cp = Number(cost_price || oldProduct.cost_price || 0);
            if (productType === 'SINGLE' && additionalQty > 0 && cp > 0) {
                const totalCost = Math.round(additionalQty * cp * 100) / 100;
                const productName = String(name || '').trim();
                await client.query(
                    `INSERT INTO expenses (gym_id, category, vendor, description, amount, bill_date, payment_mode, branch_id, created_by)
                     VALUES ($1, 'POS Purchase', 'Inventory', $2, $3, CURRENT_DATE, 'Cash', $4, $5)`,
                    [gid, `Restock: ${productName} (+${additionalQty} units @ ₹${cp})`, totalCost, branchScope.branchId, req.user.id]
                );
            }

            await client.query('COMMIT');

            return res.json({
                ...result.rows[0],
                branch_id: branchScope.branchId,
                branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
            });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('POS PRODUCT UPDATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.delete('/pos/products/:id', requirePermission('payments:write'), emptyFinanceBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const branchScope = await resolveBranchReadScope(pool, req, await loadScopedRecordBranch(pool, 'pos_products', id, gid));
        const params = [id, gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'branch_id');
        const result = await pool.query(`UPDATE pos_products SET deleted_at=NOW() WHERE id=$1 AND gym_id=$2${branchFilter} RETURNING id`, params);
        if (!result.rows.length) return res.status(404).json({ error: 'Not found.' });
        return res.json({ message: 'Product deleted.' });
    } catch (err) {
        console.error('POS PRODUCT DELETE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

// ═══════════════════════════════════════════════════════════
//   POS: Sales
// ═══════════════════════════════════════════════════════════
router.get('/pos/sales', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const params = [gid];
        const branchFilter = getBranchFilterSql(params, branchScope.branchId, 'ps.branch_id');
        const result = await pool.query(
            `SELECT ps.*, m.full_name AS member_name, u.full_name AS sold_by_name,
             COALESCE((SELECT json_agg(json_build_object('product_name',si.product_name,'quantity',si.quantity,'unit_price',si.unit_price,'total_price',si.total_price))
               FROM pos_sale_items si WHERE si.sale_id=ps.id), '[]') AS items
             FROM pos_sales ps
             LEFT JOIN members m ON m.id=ps.member_id LEFT JOIN users u ON u.id=ps.sold_by
             WHERE ps.gym_id=$1${branchFilter} ORDER BY ps.created_at DESC`, params);
        return res.json(mapBranchRows(result.rows, branchScope.branchDirectory));
    } catch (err) {
        console.error('POS SALES:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    }
});

router.post('/pos/sales', requirePermission('payments:write'), posSaleBody, async (req, res) => {
    const client = await pool.connect();
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchWriteScope(pool, req, req.body?.branch_id);
        const { member_id, items, payment_mode, notes } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items required.' });

        const requestedItems = items.map((item) => ({
            product_id: posInt(item?.product_id),
            quantity: posInt(item?.quantity),
        }));
        if (requestedItems.some((item) => !item.product_id || !item.quantity)) {
            return res.status(400).json({ error: 'Each sale item needs a valid product_id and quantity.' });
        }

        const requestedQuantities = new Map();
        for (const item of requestedItems) {
            requestedQuantities.set(item.product_id, (requestedQuantities.get(item.product_id) || 0) + item.quantity);
        }

        const productIds = Array.from(requestedQuantities.keys());

        await client.query('BEGIN');
        const lockedProductsRes = await client.query(
                        `SELECT id, name, price, stock_qty, product_type, track_stock
             FROM pos_products
             WHERE id = ANY($1::int[])
               AND gym_id = $2
                             AND branch_id = $3
               AND deleted_at IS NULL
             FOR UPDATE`,
                        [productIds, gid, branchScope.branchId]
        );

        const lockedProducts = new Map(lockedProductsRes.rows.map((row) => [Number(row.id), row]));
        const missingProductId = productIds.find((productId) => !lockedProducts.has(productId));
        if (missingProductId) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: `Product ${missingProductId} not found.` });
        }

        const requestedBundleIds = productIds.filter((productId) => normalizePosProductType(lockedProducts.get(productId)?.product_type) === 'BUNDLE');
        const bundleItemMap = new Map();
        if (requestedBundleIds.length > 0) {
            const bundleItemsRes = await client.query(
                `SELECT bi.bundle_product_id, bi.component_product_id, bi.quantity,
                        pp.id, pp.name, pp.stock_qty, pp.track_stock
                 FROM pos_bundle_items bi
                 JOIN pos_products pp ON pp.id = bi.component_product_id
                  AND pp.gym_id = $2
                  AND pp.branch_id = $3
                  AND pp.deleted_at IS NULL
                 WHERE bi.gym_id = $2 AND bi.bundle_product_id = ANY($1::int[])
                 FOR UPDATE OF pp`,
                [requestedBundleIds, gid, branchScope.branchId]
            );
            for (const item of bundleItemsRes.rows) {
                const list = bundleItemMap.get(Number(item.bundle_product_id)) || [];
                list.push(item);
                bundleItemMap.set(Number(item.bundle_product_id), list);
                if (!lockedProducts.has(Number(item.component_product_id))) {
                    lockedProducts.set(Number(item.component_product_id), item);
                }
            }

            const emptyBundleId = requestedBundleIds.find((bundleId) => !(bundleItemMap.get(bundleId) || []).length);
            if (emptyBundleId) {
                await client.query('ROLLBACK');
                return res.status(409).json({ error: `Bundle ${emptyBundleId} has no active components.` });
            }
        }

        const stockRequirements = new Map();
        for (const [productId, quantity] of requestedQuantities.entries()) {
            const product = lockedProducts.get(productId);
            const productType = normalizePosProductType(product?.product_type);
            if (productType === 'BUNDLE') {
                for (const component of bundleItemMap.get(productId) || []) {
                    if (component.track_stock === false) continue;
                    const componentId = Number(component.component_product_id);
                    stockRequirements.set(componentId, (stockRequirements.get(componentId) || 0) + (Number(component.quantity || 1) * quantity));
                }
            } else if (product.track_stock !== false) {
                stockRequirements.set(productId, (stockRequirements.get(productId) || 0) + quantity);
            }
        }

        const insufficientProductId = Array.from(stockRequirements.keys()).find((productId) => {
            const product = lockedProducts.get(productId);
            return Number(product?.stock_qty || 0) < (stockRequirements.get(productId) || 0);
        });
        if (insufficientProductId) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: `Insufficient stock for product ${insufficientProductId}.` });
        }

        for (const [productId, quantity] of stockRequirements.entries()) {
            await client.query(
                `UPDATE pos_products
                 SET stock_qty = stock_qty - $1
                 WHERE id = $2 AND gym_id = $3 AND deleted_at IS NULL`,
                [quantity, productId, gid]
            );
        }

        let totalAmount = 0;
        const validItems = [];
        for (const item of requestedItems) {
            const product = lockedProducts.get(item.product_id);
            const unitPrice = Number(product.price);
            const lineTotal = unitPrice * item.quantity;
            totalAmount += lineTotal;
            validItems.push({
                product_id: item.product_id,
                product_name: product.name,
                quantity: item.quantity,
                unit_price: unitPrice,
                total_price: lineTotal,
            });
        }

        const saleRes = await client.query(
            `INSERT INTO pos_sales (gym_id, member_id, total_amount, payment_mode, notes, branch_id, sold_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
            [gid, posInt(member_id), totalAmount, String(payment_mode||'Cash').trim(), String(notes||'').trim(), branchScope.branchId, req.user.id]);
        const saleId = saleRes.rows[0].id;

        for (const vi of validItems) {
            await client.query(
                `INSERT INTO pos_sale_items (sale_id, product_id, product_name, quantity, unit_price, total_price)
                 VALUES ($1,$2,$3,$4,$5,$6)`, [saleId, vi.product_id, vi.product_name, vi.quantity, vi.unit_price, vi.total_price]);
        }

        await client.query('COMMIT');
        return res.status(201).json({
            ...saleRes.rows[0],
            branch_id: branchScope.branchId,
            branch_name: getBranchName(branchScope.branchDirectory, branchScope.branchId),
            items: validItems,
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('POS SALE CREATE:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed' });
    } finally {
        client.release();
    }
});

// ── POS: Void Sale ──
router.post('/pos/sales/:id/void', requirePermission('payments:write'), posVoidBody, async (req, res) => {
    const client = await pool.connect();
    try {
        const gid = gymId(req);
        const saleId = posInt(req.params.id);
        if (!saleId) return res.status(400).json({ error: 'Invalid sale ID.' });
        const reason = String(req.body?.reason || '').trim().slice(0, 500);

        await client.query('BEGIN');

        const sale = await client.query(
            `SELECT id, voided_at FROM pos_sales WHERE id = $1 AND gym_id = $2 FOR UPDATE`,
            [saleId, gid]
        );
        if (sale.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Sale not found.' }); }
        if (sale.rows[0].voided_at) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Sale already voided.' }); }

        // Restore stock
        const items = await client.query(
            `SELECT psi.product_id, psi.quantity, pp.product_type, pp.track_stock
             FROM pos_sale_items psi
             LEFT JOIN pos_products pp ON pp.id = psi.product_id AND pp.gym_id = $2
             WHERE psi.sale_id = $1`,
            [saleId, gid]
        );
        const restoreRequirements = new Map();
        const bundleIds = items.rows
            .filter((item) => normalizePosProductType(item.product_type) === 'BUNDLE')
            .map((item) => Number(item.product_id));
        const bundleItemMap = new Map();
        if (bundleIds.length > 0) {
            const bundleItems = await client.query(
                `SELECT bi.bundle_product_id, bi.component_product_id, bi.quantity, pp.track_stock
                 FROM pos_bundle_items bi
                 JOIN pos_products pp ON pp.id = bi.component_product_id AND pp.gym_id = $2 AND pp.deleted_at IS NULL
                 WHERE bi.gym_id = $2 AND bi.bundle_product_id = ANY($1::int[])`,
                [bundleIds, gid]
            );
            for (const component of bundleItems.rows) {
                const list = bundleItemMap.get(Number(component.bundle_product_id)) || [];
                list.push(component);
                bundleItemMap.set(Number(component.bundle_product_id), list);
            }
        }

        for (const item of items.rows) {
            const productId = Number(item.product_id);
            const quantity = Number(item.quantity || 0);
            const productType = normalizePosProductType(item.product_type);
            if (productType === 'BUNDLE') {
                for (const component of bundleItemMap.get(productId) || []) {
                    if (component.track_stock === false) continue;
                    const componentId = Number(component.component_product_id);
                    restoreRequirements.set(componentId, (restoreRequirements.get(componentId) || 0) + (Number(component.quantity || 1) * quantity));
                }
            } else if (item.track_stock !== false) {
                restoreRequirements.set(productId, (restoreRequirements.get(productId) || 0) + quantity);
            }
        }

        for (const [productId, quantity] of restoreRequirements.entries()) {
            await client.query(
                `UPDATE pos_products SET stock_qty = stock_qty + $1 WHERE id = $2 AND gym_id = $3 AND deleted_at IS NULL`,
                [quantity, productId, gid]
            );
        }

        await client.query(
            `UPDATE pos_sales SET voided_at = NOW(), voided_by = $1, void_reason = $2 WHERE id = $3 AND gym_id = $4`,
            [req.user.id, reason, saleId, gid]
        );

        await client.query('COMMIT');
        return res.json({ message: 'Sale voided and stock restored.' });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('POS VOID SALE:', err.message);
        return res.status(500).json({ error: 'Failed to void sale.' });
    } finally {
        client.release();
    }
});

// ── POS: Stock Adjustment ──
router.post('/pos/products/:id/adjust-stock', requirePermission('payments:write'), posStockAdjustmentBody, async (req, res) => {
    try {
        const gid = gymId(req);
        const productId = posInt(req.params.id);
        if (!productId) return res.status(400).json({ error: 'Invalid product ID.' });

        const adjustment = Number.parseInt(req.body?.adjustment, 10);
        if (!Number.isInteger(adjustment) || adjustment === 0) {
            return res.status(400).json({ error: 'adjustment must be a non-zero integer.' });
        }

        const reason = String(req.body?.reason || '').trim().slice(0, 500);

        const result = await pool.query(
            `UPDATE pos_products SET stock_qty = GREATEST(0, stock_qty + $1)
             WHERE id = $2 AND gym_id = $3 AND deleted_at IS NULL
             RETURNING id, name, stock_qty`,
            [adjustment, productId, gid]
        );

        if (result.rows.length === 0) return res.status(404).json({ error: 'Product not found.' });
        return res.json({ message: `Stock adjusted by ${adjustment > 0 ? '+' : ''}${adjustment}.`, product: result.rows[0], reason });
    } catch (err) {
        console.error('POS STOCK ADJUST:', err.message);
        return res.status(500).json({ error: 'Failed to adjust stock.' });
    }
});

// ── POS: Low-Stock Products ──
router.get('/pos/low-stock', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const result = await pool.query(
                        `SELECT id, name, category, stock_qty, low_stock_threshold, sku, branch_id, product_type, track_stock
             FROM pos_products
             WHERE gym_id = $1 AND deleted_at IS NULL AND is_active = TRUE
                             AND COALESCE(track_stock, TRUE) = TRUE
                             AND COALESCE(product_type, 'SINGLE') = 'SINGLE'
               AND stock_qty <= low_stock_threshold
             ORDER BY stock_qty ASC`,
            [gid]
        );
        return res.json({ lowStockProducts: result.rows });
    } catch (err) {
        console.error('POS LOW STOCK:', err.message);
        return res.status(500).json({ error: 'Failed to load low-stock products.' });
    }
});

// ═══════════════════════════════════════════════════════════
//   POS: Analytics
// ═══════════════════════════════════════════════════════════
router.get('/pos/analytics', requirePermission('payments:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const branchScope = await resolveBranchReadScope(pool, req);
        const branchId = branchScope.branchId;
        const branchParam = branchId ? [gid, branchId] : [gid];
        const branchFilter = branchId ? ' AND ps.branch_id = $2' : '';
        const productBranchFilter = branchId ? ' AND branch_id = $2' : '';

        const [analyticsRes, stockRes, topRes] = await Promise.all([
            pool.query(
                `SELECT
                    COALESCE(SUM(psi.total_price), 0)::NUMERIC AS revenue,
                    COALESCE(SUM(psi.quantity * COALESCE(pp.cost_price, 0)), 0)::NUMERIC AS cogs,
                    COALESCE(SUM(psi.quantity), 0)::INTEGER AS units_sold,
                    COALESCE(COUNT(DISTINCT ps.id), 0)::INTEGER AS total_sales
                 FROM pos_sale_items psi
                 JOIN pos_sales ps ON ps.id = psi.sale_id AND ps.gym_id = $1 AND ps.voided_at IS NULL${branchFilter}
                 LEFT JOIN pos_products pp ON pp.id = psi.product_id`,
                branchParam),
            pool.query(
                `SELECT
                    COALESCE(SUM(price * stock_qty) FILTER (WHERE COALESCE(track_stock, TRUE) = TRUE AND COALESCE(product_type, 'SINGLE') = 'SINGLE'), 0)::NUMERIC AS stock_value,
                    COALESCE(SUM(cost_price * stock_qty) FILTER (WHERE COALESCE(track_stock, TRUE) = TRUE AND COALESCE(product_type, 'SINGLE') = 'SINGLE'), 0)::NUMERIC AS stock_cost,
                    COALESCE(COUNT(*) FILTER (WHERE COALESCE(track_stock, TRUE) = TRUE AND COALESCE(product_type, 'SINGLE') = 'SINGLE' AND stock_qty > 0 AND stock_qty <= low_stock_threshold), 0)::INTEGER AS low_stock_count,
                    COALESCE(COUNT(*) FILTER (WHERE COALESCE(track_stock, TRUE) = TRUE AND COALESCE(product_type, 'SINGLE') = 'SINGLE' AND stock_qty = 0), 0)::INTEGER AS out_of_stock_count,
                    COALESCE(COUNT(*), 0)::INTEGER AS total_products
                 FROM pos_products WHERE gym_id = $1 AND deleted_at IS NULL${productBranchFilter}`,
                branchParam),
            pool.query(
                `SELECT
                    COALESCE(psi.product_name, pp.name, 'Unknown') AS name,
                    SUM(psi.total_price)::NUMERIC AS revenue,
                    SUM(psi.quantity)::INTEGER AS units_sold,
                    COALESCE(SUM(psi.quantity * COALESCE(pp.cost_price, 0)), 0)::NUMERIC AS cogs
                 FROM pos_sale_items psi
                 JOIN pos_sales ps ON ps.id = psi.sale_id AND ps.gym_id = $1 AND ps.voided_at IS NULL${branchFilter}
                 LEFT JOIN pos_products pp ON pp.id = psi.product_id
                 GROUP BY COALESCE(psi.product_name, pp.name, 'Unknown')
                 ORDER BY revenue DESC LIMIT 5`,
                branchParam),
        ]);

        const a = analyticsRes.rows[0] || {};
        const s = stockRes.rows[0] || {};
        const revenue = Number(a.revenue || 0);
        const cogs = Number(a.cogs || 0);
        const profit = revenue - cogs;
        const margin = revenue > 0 ? Math.round((profit / revenue) * 100 * 10) / 10 : 0;
        const totalSales = Number(a.total_sales || 0);

        return res.json({
            revenue,
            cogs,
            profit,
            margin,
            units_sold: Number(a.units_sold || 0),
            total_sales: totalSales,
            avg_sale: totalSales > 0 ? Math.round(revenue / totalSales) : 0,
            stock_value: Number(s.stock_value || 0),
            stock_cost: Number(s.stock_cost || 0),
            low_stock_count: Number(s.low_stock_count || 0),
            out_of_stock_count: Number(s.out_of_stock_count || 0),
            total_products: Number(s.total_products || 0),
            top_products: topRes.rows,
        });
    } catch (err) {
        console.error('POS ANALYTICS:', err.message);
        if (err instanceof BranchAccessError) {
            return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed to load POS analytics.' });
    }
});

// ═══════════════════════════════════════════════════════════
//   ACCESS POLICIES
// ═══════════════════════════════════════════════════════════
router.get('/access-policies', requirePermission('attendance:read'), async (req, res) => {
    try {
        const gid = gymId(req);
        const result = await pool.query(
            `SELECT ap.*, p.name AS plan_name FROM access_policies ap
             LEFT JOIN plans p ON p.id = ap.plan_id WHERE ap.gym_id=$1 ORDER BY ap.created_at DESC`, [gid]);
        return res.json(result.rows);
    } catch (err) { console.error('ACCESS POLICIES:', err.message); return res.status(500).json({ error: 'Failed' }); }
});

router.post('/access-policies', requirePermission('attendance:write'), accessPolicyBody, async (req, res) => {
    try {
        const gid = gymId(req);
        const { plan_id, name, allowed_days, allowed_from, allowed_to, is_offpeak_only, enforce_freeze, max_daily_visits } = req.body || {};
        const result = await pool.query(
            `INSERT INTO access_policies (gym_id, plan_id, name, allowed_days, allowed_from, allowed_to, is_offpeak_only, enforce_freeze, max_daily_visits)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [gid, posInt(plan_id), String(name||'').trim(), String(allowed_days||'').trim(),
             allowed_from||null, allowed_to||null, Boolean(is_offpeak_only), enforce_freeze !== false, posInt(max_daily_visits, 0)]);
        return res.status(201).json(result.rows[0]);
    } catch (err) { console.error('ACCESS POLICY CREATE:', err.message); return res.status(500).json({ error: 'Failed' }); }
});

router.put('/access-policies/:id', requirePermission('attendance:write'), accessPolicyUpdateBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        const { plan_id, name, allowed_days, allowed_from, allowed_to, is_offpeak_only, enforce_freeze, max_daily_visits, is_active } = req.body || {};
        const result = await pool.query(
            `UPDATE access_policies SET plan_id=$1, name=$2, allowed_days=$3, allowed_from=$4, allowed_to=$5,
             is_offpeak_only=$6, enforce_freeze=$7, max_daily_visits=$8, is_active=$9
             WHERE id=$10 AND gym_id=$11 RETURNING *`,
            [posInt(plan_id), String(name||'').trim(), String(allowed_days||'').trim(),
             allowed_from||null, allowed_to||null, Boolean(is_offpeak_only), enforce_freeze !== false,
             posInt(max_daily_visits, 0), is_active !== false, id, gid]);
        if (!result.rows.length) return res.status(404).json({ error: 'Not found.' });
        return res.json(result.rows[0]);
    } catch (err) { console.error('ACCESS POLICY UPDATE:', err.message); return res.status(500).json({ error: 'Failed' }); }
});

router.delete('/access-policies/:id', requirePermission('attendance:write'), emptyFinanceBody, async (req, res) => {
    try {
        const gid = gymId(req); const id = posInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid id.' });
        await pool.query('DELETE FROM access_policies WHERE id=$1 AND gym_id=$2', [id, gid]);
        return res.json({ message: 'Policy deleted.' });
    } catch (err) { console.error('ACCESS POLICY DELETE:', err.message); return res.status(500).json({ error: 'Failed' }); }
});

module.exports = router;
