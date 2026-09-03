const { createValidatedRouter } = require('../middleware/validatedRouter');
const { pool, adminPool } = require('../config/db');
const auth = require('../middleware/authMiddleware');
const saasMiddleware = require('../middleware/saasMiddleware');
const { requireOwner } = require('../middleware/rbac');
const { strictBody } = require('../middleware/strictRequest');
const { ensureWhatsAppDeliverySchema } = require('../utils/whatsappDelivery');

const router = createValidatedRouter();

const growthSettingsBody = strictBody([
    'public_slug',
    'public_profile',
    'local_seo_profile',
    'referral_settings',
    'review_settings',
    'recurring_billing_settings',
], {
    fieldRules: {
        public_slug: { type: 'string', maxLength: 120 },
        public_profile: { type: 'object' },
        local_seo_profile: { type: 'object' },
        referral_settings: { type: 'object' },
        review_settings: { type: 'object' },
        recurring_billing_settings: { type: 'object' },
    },
});

const dunningRunBody = strictBody(['payment_ids', 'channel'], {
    allowEmpty: true,
    fieldRules: {
        payment_ids: { type: 'array', maxItems: 100 },
        channel: { type: 'string', enum: ['WHATSAPP', 'SMS', 'CALL_TASK'], caseInsensitive: true },
    },
});

const reviewRequestBody = strictBody(['member_ids', 'channel'], {
    requiredFields: ['member_ids'],
    fieldRules: {
        member_ids: { type: 'array', minItems: 1, maxItems: 100 },
        channel: { type: 'string', enum: ['WHATSAPP', 'SMS', 'IN_APP'], caseInsensitive: true },
    },
});

const emptyGrowthBody = strictBody([], { allowEmpty: true });
let ensureGrowthSchemaPromise;

const cleanText = (value, max = 240) => String(value || '').trim().slice(0, max);
const parseJsonObject = (value) => (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};

const slugify = (value) => cleanText(value, 100)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);

const ensureGrowthSchema = async () => {
    if (!ensureGrowthSchemaPromise) {
        ensureGrowthSchemaPromise = (async () => {
            await adminPool.query(`
                ALTER TABLE gyms
                ADD COLUMN IF NOT EXISTS phone VARCHAR(30),
                ADD COLUMN IF NOT EXISTS email VARCHAR(120),
                ADD COLUMN IF NOT EXISTS address TEXT,
                ADD COLUMN IF NOT EXISTS website TEXT,
                ADD COLUMN IF NOT EXISTS support_whatsapp VARCHAR(30),
                ADD COLUMN IF NOT EXISTS public_slug VARCHAR(120),
                ADD COLUMN IF NOT EXISTS public_profile JSONB DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS local_seo_profile JSONB DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS referral_settings JSONB DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS review_settings JSONB DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS recurring_billing_settings JSONB DEFAULT '{}'::jsonb;
            `);

            await adminPool.query(`
                ALTER TABLE leads
                ADD COLUMN IF NOT EXISTS source_detail VARCHAR(240) DEFAULT '',
                ADD COLUMN IF NOT EXISTS utm_source VARCHAR(120) DEFAULT '',
                ADD COLUMN IF NOT EXISTS utm_medium VARCHAR(120) DEFAULT '',
                ADD COLUMN IF NOT EXISTS utm_campaign VARCHAR(120) DEFAULT '',
                ADD COLUMN IF NOT EXISTS referral_code VARCHAR(80) DEFAULT '',
                ADD COLUMN IF NOT EXISTS public_widget_source VARCHAR(120) DEFAULT '',
                ADD COLUMN IF NOT EXISTS ai_front_desk_summary TEXT DEFAULT '';
            `);

            await adminPool.query(`
                ALTER TABLE members
                ADD COLUMN IF NOT EXISTS referral_code VARCHAR(80),
                ADD COLUMN IF NOT EXISTS referred_by_code VARCHAR(80),
                ADD COLUMN IF NOT EXISTS review_last_requested_at TIMESTAMPTZ;
            `);

            await adminPool.query(`
                ALTER TABLE payments
                ADD COLUMN IF NOT EXISTS recurring_enabled BOOLEAN DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS autopay_status VARCHAR(30) DEFAULT 'NOT_ENABLED',
                ADD COLUMN IF NOT EXISTS dunning_attempts INTEGER DEFAULT 0,
                ADD COLUMN IF NOT EXISTS last_dunning_at TIMESTAMPTZ;
            `);

            await adminPool.query(`
                CREATE TABLE IF NOT EXISTS dunning_runs (
                    id SERIAL PRIMARY KEY,
                    gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                    channel VARCHAR(30) DEFAULT 'WHATSAPP',
                    candidate_count INTEGER DEFAULT 0,
                    total_due NUMERIC(12, 2) DEFAULT 0,
                    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS dunning_attempts (
                    id SERIAL PRIMARY KEY,
                    gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                    run_id INTEGER REFERENCES dunning_runs(id) ON DELETE SET NULL,
                    payment_id INTEGER REFERENCES payments(id) ON DELETE CASCADE,
                    member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
                    channel VARCHAR(30) DEFAULT 'WHATSAPP',
                    amount_due NUMERIC(12, 2) DEFAULT 0,
                    status VARCHAR(30) DEFAULT 'QUEUED',
                    message TEXT DEFAULT '',
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS review_requests (
                    id SERIAL PRIMARY KEY,
                    gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                    member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
                    channel VARCHAR(30) DEFAULT 'WHATSAPP',
                    review_url TEXT DEFAULT '',
                    status VARCHAR(30) DEFAULT 'QUEUED',
                    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS member_referrals (
                    id SERIAL PRIMARY KEY,
                    gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                    referrer_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
                    lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
                    referral_code VARCHAR(80) DEFAULT '',
                    reward_status VARCHAR(30) DEFAULT 'PENDING',
                    reward_value NUMERIC(10, 2) DEFAULT 0,
                    source VARCHAR(80) DEFAULT 'Public Funnel',
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );
            `);

            await adminPool.query(`
                CREATE UNIQUE INDEX IF NOT EXISTS idx_gyms_public_slug_unique
                    ON gyms (LOWER(public_slug))
                    WHERE public_slug IS NOT NULL AND public_slug <> '';
                CREATE UNIQUE INDEX IF NOT EXISTS idx_members_referral_code_unique
                    ON members (gym_id, referral_code)
                    WHERE referral_code IS NOT NULL AND referral_code <> '';
                CREATE INDEX IF NOT EXISTS idx_leads_public_attribution
                    ON leads (gym_id, utm_source, utm_campaign, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_dunning_attempts_gym_created
                    ON dunning_attempts (gym_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_review_requests_gym_created
                    ON review_requests (gym_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_member_referrals_gym_created
                    ON member_referrals (gym_id, created_at DESC);
            `);
        })();
    }

    await ensureGrowthSchemaPromise;
};

const normalizeSlug = (value, fallback) => {
    const slug = slugify(value);
    return slug || fallback;
};

const limitedObject = (value, allowedKeys) => {
    const input = parseJsonObject(value);
    return allowedKeys.reduce((acc, key) => {
        if (input[key] === undefined || input[key] === null) return acc;
        if (typeof input[key] === 'boolean') {
            acc[key] = input[key];
        } else if (typeof input[key] === 'number') {
            acc[key] = Number.isFinite(input[key]) ? input[key] : 0;
        } else {
            acc[key] = cleanText(input[key], key.includes('description') || key.includes('about') ? 1000 : 240);
        }
        return acc;
    }, {});
};

const normalizeSettings = (body = {}) => ({
    public_profile: limitedObject(body.public_profile, ['headline', 'description', 'trial_cta', 'offer_text', 'hero_image_url', 'instagram_url', 'maps_url']),
    local_seo_profile: limitedObject(body.local_seo_profile, ['seo_title', 'seo_description', 'google_business_url', 'primary_area', 'offer_keywords']),
    referral_settings: limitedObject(body.referral_settings, ['enabled', 'reward_text', 'reward_value', 'terms']),
    review_settings: limitedObject(body.review_settings, ['enabled', 'google_review_url', 'minimum_checkins', 'private_feedback_text']),
    recurring_billing_settings: limitedObject(body.recurring_billing_settings, ['enabled', 'provider', 'retry_days', 'member_update_link_text', 'lock_access_after_days']),
});

const getFrontendBaseUrl = (req) => {
    const configured = cleanText(process.env.PUBLIC_FRONTEND_URL || process.env.FRONTEND_URL || '', 2048).replace(/\/+$/, '');
    if (configured) return configured;
    const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim() || 'http';
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    return host ? `${protocol}://${host}` : 'http://localhost:5173';
};

const getApiBaseUrl = (req) => {
    const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim() || 'http';
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    return host ? `${protocol}://${host}` : 'http://localhost:5000';
};

const ensureGymSlug = async (gym) => {
    const existingSlug = cleanText(gym.public_slug, 120);
    if (existingSlug) return existingSlug;

    const generatedSlug = `${normalizeSlug(gym.name, 'gym')}-${gym.id}`;
    await pool.query('UPDATE gyms SET public_slug = $1 WHERE id = $2 AND COALESCE(public_slug, \'\') = \'\'', [generatedSlug, gym.id]);
    return generatedSlug;
};

const loadGym = async (gymId) => {
    const result = await pool.query(
        `SELECT id, name, city, phone, email, address, website, support_whatsapp, public_slug,
                public_profile, local_seo_profile, referral_settings, review_settings, recurring_billing_settings
         FROM gyms
         WHERE id = $1
         LIMIT 1`,
        [gymId]
    );
    return result.rows[0] || null;
};

const loadLeadAttribution = async (gymId) => {
    const result = await pool.query(
        `SELECT
            COALESCE(NULLIF(utm_source, ''), NULLIF(source, ''), 'Unknown') AS source,
            COALESCE(NULLIF(utm_campaign, ''), 'General') AS campaign,
            COUNT(*)::INTEGER AS leads,
            COUNT(*) FILTER (WHERE status = 'TRIAL_BOOKED')::INTEGER AS trials,
            COUNT(*) FILTER (WHERE status = 'WON')::INTEGER AS wins
         FROM leads
         WHERE gym_id = $1
           AND created_at >= NOW() - INTERVAL '30 days'
         GROUP BY 1, 2
         ORDER BY leads DESC, wins DESC
         LIMIT 12`,
        [gymId]
    );
    return result.rows;
};

const loadDunningCandidates = async (gymId, limit = 20, paymentIds = []) => {
    const ids = Array.from(new Set((Array.isArray(paymentIds) ? paymentIds : [])
        .map((value) => Number.parseInt(value, 10))
        .filter((value) => Number.isInteger(value) && value > 0)));
    const params = [gymId, Math.max(1, Math.min(Number.parseInt(limit, 10) || 20, 100))];
    let idFilter = '';
    if (ids.length > 0) {
        params.push(ids);
        idFilter = `AND p.id = ANY($${params.length}::int[])`;
    }

    const result = await pool.query(
        `SELECT p.id, p.user_id AS member_id, p.plan_id, p.amount_due, p.total_amount, p.payment_date,
                p.autopay_status, p.dunning_attempts, p.last_dunning_at,
                m.full_name, m.phone, m.email, pl.name AS plan_name
         FROM payments p
         INNER JOIN members m ON m.id = p.user_id AND m.gym_id = p.gym_id AND m.deleted_at IS NULL
         LEFT JOIN plans pl ON pl.id = p.plan_id AND pl.gym_id = p.gym_id
         WHERE p.gym_id = $1
           AND p.deleted_at IS NULL
           AND COALESCE(p.amount_due, 0) > 0
           ${idFilter}
         ORDER BY COALESCE(p.last_dunning_at, '1970-01-01'::timestamptz) ASC, p.amount_due DESC, p.payment_date ASC
         LIMIT $2`,
        params
    );
    return result.rows.map((row) => ({
        ...row,
        amount_due: Number(row.amount_due || 0),
        total_amount: Number(row.total_amount || 0),
        dunning_attempts: Number(row.dunning_attempts || 0),
    }));
};

const loadReviewCandidates = async (gymId) => {
    const result = await pool.query(
        `WITH active_membership AS (
            SELECT DISTINCT ON (member_id) member_id, end_date, status
            FROM memberships
            WHERE gym_id = $1 AND deleted_at IS NULL
            ORDER BY member_id, end_date DESC NULLS LAST, created_at DESC
         ), visits AS (
            SELECT member_id, COUNT(*)::INTEGER AS checkins_30d, MAX(check_in_time) AS last_checkin
            FROM attendance
            WHERE gym_id = $1 AND deleted_at IS NULL AND check_in_time >= NOW() - INTERVAL '30 days'
            GROUP BY member_id
         )
         SELECT m.id, m.full_name, m.phone, m.email, m.review_last_requested_at,
                COALESCE(v.checkins_30d, 0)::INTEGER AS checkins_30d,
                COALESCE(v.last_checkin, m.last_visit) AS last_checkin
         FROM members m
         LEFT JOIN active_membership am ON am.member_id = m.id
         LEFT JOIN visits v ON v.member_id = m.id
         WHERE m.gym_id = $1
           AND m.deleted_at IS NULL
           AND COALESCE(am.status, m.status) IN ('ACTIVE', 'EXPIRING SOON')
           AND COALESCE(v.checkins_30d, 0) >= 3
           AND (m.review_last_requested_at IS NULL OR m.review_last_requested_at < NOW() - INTERVAL '30 days')
         ORDER BY COALESCE(v.checkins_30d, 0) DESC, COALESCE(v.last_checkin, m.last_visit) DESC NULLS LAST
         LIMIT 20`,
        [gymId]
    );
    return result.rows;
};

const loadReferralSummary = async (gymId) => {
    const [summary, topReferrers] = await Promise.all([
        pool.query(
            `SELECT COUNT(*)::INTEGER AS total,
                    COUNT(*) FILTER (WHERE reward_status = 'PENDING')::INTEGER AS pending,
                    COUNT(*) FILTER (WHERE reward_status = 'APPROVED')::INTEGER AS approved,
                    COALESCE(SUM(reward_value), 0)::NUMERIC(10, 2) AS reward_value
             FROM member_referrals
             WHERE gym_id = $1`,
            [gymId]
        ),
        pool.query(
            `SELECT COALESCE(m.full_name, 'Unknown') AS full_name, mr.referral_code,
                    COUNT(*)::INTEGER AS referrals,
                    COUNT(*) FILTER (WHERE l.status = 'WON')::INTEGER AS converted
             FROM member_referrals mr
             LEFT JOIN members m ON m.id = mr.referrer_member_id
             LEFT JOIN leads l ON l.id = mr.lead_id
             WHERE mr.gym_id = $1
             GROUP BY m.full_name, mr.referral_code
             ORDER BY referrals DESC, converted DESC
             LIMIT 8`,
            [gymId]
        ),
    ]);

    return {
        summary: {
            total: Number(summary.rows[0]?.total || 0),
            pending: Number(summary.rows[0]?.pending || 0),
            approved: Number(summary.rows[0]?.approved || 0),
            reward_value: Number(summary.rows[0]?.reward_value || 0),
        },
        top_referrers: topReferrers.rows,
    };
};

const loadInboxThreads = async (gymId) => {
    await ensureWhatsAppDeliverySchema();
    const [leadThreads, memberThreads, messageThreads] = await Promise.all([
        pool.query(
            `SELECT id, 'LEAD' AS kind, full_name, phone, email, status,
                    source, source_detail, utm_source, utm_campaign, next_follow_up_at, trial_date,
                    COALESCE(last_contacted_at, updated_at, created_at) AS last_activity_at,
                    notes AS preview
             FROM leads
             WHERE gym_id = $1
               AND status NOT IN ('WON', 'LOST')
             ORDER BY COALESCE(next_follow_up_at, trial_date, last_contacted_at, updated_at, created_at) DESC NULLS LAST
             LIMIT 25`,
            [gymId]
        ),
        pool.query(
            `WITH latest_due AS (
                SELECT DISTINCT ON (p.user_id) p.user_id, p.amount_due, p.last_dunning_at
                FROM payments p
                WHERE p.gym_id = $1 AND p.deleted_at IS NULL AND COALESCE(p.amount_due, 0) > 0
                ORDER BY p.user_id, p.payment_date DESC NULLS LAST, p.id DESC
             )
             SELECT m.id, 'MEMBER' AS kind, m.full_name, m.phone, m.email, m.status,
                    'Member' AS source, '' AS source_detail, '' AS utm_source, '' AS utm_campaign,
                    NULL::timestamptz AS next_follow_up_at, NULL::timestamptz AS trial_date,
                    COALESCE(ld.last_dunning_at, m.last_visit, m.created_at) AS last_activity_at,
                    CASE WHEN COALESCE(ld.amount_due, 0) > 0 THEN CONCAT('Due: Rs ', ld.amount_due) ELSE 'Member follow-up' END AS preview
             FROM members m
             LEFT JOIN latest_due ld ON ld.user_id = m.id
             WHERE m.gym_id = $1 AND m.deleted_at IS NULL
               AND (COALESCE(ld.amount_due, 0) > 0 OR m.last_visit < NOW() - INTERVAL '14 days')
             ORDER BY COALESCE(ld.amount_due, 0) DESC, COALESCE(ld.last_dunning_at, m.last_visit, m.created_at) DESC NULLS LAST
             LIMIT 25`,
            [gymId]
        ),
        pool.query(
            `SELECT id, 'MESSAGE' AS kind, recipient_name AS full_name, recipient_number AS phone, '' AS email,
                    current_status AS status, source_kind AS source, source_label AS source_detail,
                    '' AS utm_source, '' AS utm_campaign, NULL::timestamptz AS next_follow_up_at,
                    NULL::timestamptz AS trial_date, COALESCE(read_at, delivered_at, sent_at, submitted_at, failed_at, created_at) AS last_activity_at,
                    message_preview AS preview
             FROM whatsapp_delivery_logs
             WHERE gym_id = $1
             ORDER BY COALESCE(read_at, delivered_at, sent_at, submitted_at, failed_at, created_at) DESC NULLS LAST
             LIMIT 20`,
            [gymId]
        ),
    ]);

    return [...leadThreads.rows, ...memberThreads.rows, ...messageThreads.rows]
        .sort((a, b) => new Date(b.last_activity_at || 0).getTime() - new Date(a.last_activity_at || 0).getTime())
        .slice(0, 40);
};

const buildPublicLinks = ({ req, gym, slug }) => {
    const frontendBase = getFrontendBaseUrl(req);
    const apiBase = getApiBaseUrl(req);
    return {
        public_url: `${frontendBase}/g/${slug}`,
        api_url: `${apiBase}/api/public/gyms/${slug}`,
        widget_script_url: `${apiBase}/api/public/gyms/${slug}/widget.js`,
        widget_snippet: `<script async src="${apiBase}/api/public/gyms/${slug}/widget.js"></script>`,
        referral_link_template: `${frontendBase}/g/${slug}?ref={{referral_code}}`,
        display_name: gym.name || 'GymVault',
    };
};

router.use(auth, saasMiddleware, requireOwner);

router.get('/overview', async (req, res) => {
    try {
        await ensureGrowthSchema();
        const gymId = req.user.gym_id;
        const gym = await loadGym(gymId);
        if (!gym) return res.status(404).json({ error: 'Gym not found.' });

        const slug = await ensureGymSlug(gym);
        gym.public_slug = slug;
        const [leadAttribution, dunningCandidates, reviewCandidates, referralSummary, inboxThreads] = await Promise.all([
            loadLeadAttribution(gymId),
            loadDunningCandidates(gymId, 20),
            loadReviewCandidates(gymId),
            loadReferralSummary(gymId),
            loadInboxThreads(gymId),
        ]);

        return res.json({
            gym: {
                id: Number(gym.id),
                name: gym.name || '',
                city: gym.city || '',
                phone: gym.phone || '',
                email: gym.email || '',
                address: gym.address || '',
                website: gym.website || '',
                support_whatsapp: gym.support_whatsapp || '',
                public_slug: slug,
                public_profile: parseJsonObject(gym.public_profile),
                local_seo_profile: parseJsonObject(gym.local_seo_profile),
                referral_settings: parseJsonObject(gym.referral_settings),
                review_settings: parseJsonObject(gym.review_settings),
                recurring_billing_settings: parseJsonObject(gym.recurring_billing_settings),
            },
            links: buildPublicLinks({ req, gym, slug }),
            lead_attribution: leadAttribution,
            dunning: {
                candidates: dunningCandidates,
                total_due: dunningCandidates.reduce((sum, item) => sum + Number(item.amount_due || 0), 0),
            },
            reviews: {
                candidates: reviewCandidates,
            },
            referrals: referralSummary,
            inbox: {
                threads: inboxThreads,
            },
        });
    } catch (err) {
        console.error('GROWTH OVERVIEW ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to load Growth OS.' });
    }
});

router.put('/settings', growthSettingsBody, async (req, res) => {
    try {
        await ensureGrowthSchema();
        const gymId = req.user.gym_id;
        const gym = await loadGym(gymId);
        if (!gym) return res.status(404).json({ error: 'Gym not found.' });

        const settings = normalizeSettings(req.body || {});
        const nextSlug = normalizeSlug(req.body?.public_slug, `${slugify(gym.name || 'gym')}-${gymId}`);
        await pool.query(
            `UPDATE gyms
             SET public_slug = $2,
                 public_profile = COALESCE(public_profile, '{}'::jsonb) || $3::jsonb,
                 local_seo_profile = COALESCE(local_seo_profile, '{}'::jsonb) || $4::jsonb,
                 referral_settings = COALESCE(referral_settings, '{}'::jsonb) || $5::jsonb,
                 review_settings = COALESCE(review_settings, '{}'::jsonb) || $6::jsonb,
                 recurring_billing_settings = COALESCE(recurring_billing_settings, '{}'::jsonb) || $7::jsonb
             WHERE id = $1`,
            [
                gymId,
                nextSlug,
                JSON.stringify(settings.public_profile),
                JSON.stringify(settings.local_seo_profile),
                JSON.stringify(settings.referral_settings),
                JSON.stringify(settings.review_settings),
                JSON.stringify(settings.recurring_billing_settings),
            ]
        );

        return res.json({ message: 'Growth settings saved.', public_slug: nextSlug });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ error: 'This public page slug is already taken.' });
        }
        console.error('GROWTH SETTINGS SAVE ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to save Growth settings.' });
    }
});

router.post('/dunning/run', dunningRunBody, async (req, res) => {
    const client = await pool.connect();
    try {
        await ensureGrowthSchema();
        const gymId = req.user.gym_id;
        const channel = cleanText(req.body?.channel || 'WHATSAPP', 30).toUpperCase() || 'WHATSAPP';
        const candidates = await loadDunningCandidates(gymId, 50, req.body?.payment_ids || []);
        const totalDue = candidates.reduce((sum, item) => sum + Number(item.amount_due || 0), 0);

        await client.query('BEGIN');
        const runResult = await client.query(
            `INSERT INTO dunning_runs (gym_id, channel, candidate_count, total_due, created_by)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [gymId, channel, candidates.length, totalDue, req.user.id || null]
        );
        const runId = runResult.rows[0].id;

        for (const item of candidates) {
            const message = `${item.full_name}, Rs ${Number(item.amount_due || 0).toLocaleString('en-IN')} is still pending for ${item.plan_name || 'your membership'}. Please clear it to keep access smooth.`;
            await client.query(
                `INSERT INTO dunning_attempts (gym_id, run_id, payment_id, member_id, channel, amount_due, status, message)
                 VALUES ($1, $2, $3, $4, $5, $6, 'QUEUED', $7)`,
                [gymId, runId, item.id, item.member_id, channel, item.amount_due, message]
            );
        }

        if (candidates.length > 0) {
            await client.query(
                `UPDATE payments
                 SET dunning_attempts = COALESCE(dunning_attempts, 0) + 1,
                     last_dunning_at = NOW(),
                     autopay_status = CASE WHEN COALESCE(autopay_status, '') = 'ACTIVE' THEN autopay_status ELSE 'DUNNING_ACTIVE' END
                 WHERE gym_id = $1 AND id = ANY($2::int[])`,
                [gymId, candidates.map((item) => Number(item.id))]
            );
        }

        await client.query(
            `INSERT INTO notifications (gym_id, title, message)
             VALUES ($1, 'Payment recovery queued', $2)`,
            [gymId, `${candidates.length} due follow-up ${candidates.length === 1 ? 'task was' : 'tasks were'} queued for Rs ${totalDue.toLocaleString('en-IN')}.`]
        );
        await client.query('COMMIT');

        return res.json({
            message: 'Payment recovery run queued.',
            run: runResult.rows[0],
            candidates,
        });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_rollbackErr) {}
        console.error('DUNNING RUN ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to queue payment recovery.' });
    } finally {
        client.release();
    }
});

router.post('/reviews/request', reviewRequestBody, async (req, res) => {
    const client = await pool.connect();
    try {
        await ensureGrowthSchema();
        const gymId = req.user.gym_id;
        const channel = cleanText(req.body?.channel || 'WHATSAPP', 30).toUpperCase() || 'WHATSAPP';
        const memberIds = Array.from(new Set((req.body?.member_ids || [])
            .map((value) => Number.parseInt(value, 10))
            .filter((value) => Number.isInteger(value) && value > 0)))
            .slice(0, 100);
        const gym = await loadGym(gymId);
        const reviewSettings = parseJsonObject(gym?.review_settings);
        const reviewUrl = cleanText(reviewSettings.google_review_url || '', 2048);

        await client.query('BEGIN');
        const memberResult = await client.query(
            `SELECT id, full_name
             FROM members
             WHERE gym_id = $1 AND deleted_at IS NULL AND id = ANY($2::int[])`,
            [gymId, memberIds]
        );

        for (const member of memberResult.rows) {
            await client.query(
                `INSERT INTO review_requests (gym_id, member_id, channel, review_url, status, created_by)
                 VALUES ($1, $2, $3, $4, 'QUEUED', $5)`,
                [gymId, member.id, channel, reviewUrl, req.user.id || null]
            );
        }

        if (memberResult.rows.length > 0) {
            await client.query(
                `UPDATE members
                 SET review_last_requested_at = NOW()
                 WHERE gym_id = $1 AND id = ANY($2::int[])`,
                [gymId, memberResult.rows.map((member) => Number(member.id))]
            );
        }

        await client.query(
            `INSERT INTO notifications (gym_id, title, message)
             VALUES ($1, 'Review requests queued', $2)`,
            [gymId, `${memberResult.rows.length} happy-member review ${memberResult.rows.length === 1 ? 'request is' : 'requests are'} ready for ${channel}.`]
        );
        await client.query('COMMIT');

        return res.json({
            message: 'Review requests queued.',
            queued_count: memberResult.rows.length,
            review_url: reviewUrl,
        });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_rollbackErr) {}
        console.error('REVIEW REQUEST ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to queue review requests.' });
    } finally {
        client.release();
    }
});

router.get('/inbox', async (req, res) => {
    try {
        await ensureGrowthSchema();
        const threads = await loadInboxThreads(req.user.gym_id);
        return res.json({ threads });
    } catch (err) {
        console.error('GROWTH INBOX ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to load unified inbox.' });
    }
});

router.post('/referrals/backfill-codes', emptyGrowthBody, async (req, res) => {
    try {
        await ensureGrowthSchema();
        const result = await pool.query(
            `UPDATE members
             SET referral_code = CONCAT('GV', gym_id, 'M', id)
             WHERE gym_id = $1
               AND deleted_at IS NULL
               AND COALESCE(referral_code, '') = ''
             RETURNING id, full_name, referral_code`,
            [req.user.gym_id]
        );
        return res.json({ message: 'Referral codes generated.', members: result.rows });
    } catch (err) {
        console.error('REFERRAL CODE BACKFILL ERROR:', err.message);
        return res.status(500).json({ error: 'Failed to generate referral codes.' });
    }
});

module.exports = router;
module.exports.ensureGrowthSchema = ensureGrowthSchema;