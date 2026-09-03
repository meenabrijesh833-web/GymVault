const { createValidatedRouter } = require('../middleware/validatedRouter');
const { pool, adminPool } = require('../config/db');
const { strictBody } = require('../middleware/strictRequest');
const { normalizeLocalIndianPhone } = require('../utils/msg91');

const router = createValidatedRouter();

const publicLeadBody = strictBody([
    'full_name',
    'phone',
    'email',
    'source',
    'source_detail',
    'message',
    'goal',
    'trial_date',
    'class_session_id',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'referral_code',
    'branch_id',
], {
    requiredFields: ['full_name', 'phone'],
    fieldRules: {
        full_name: { type: 'string', minLength: 2, maxLength: 120 },
        phone: { type: 'string', pattern: /^(?=(?:\D*\d){10}\D*$)[+\d\s().-]+$/, maxLength: 30 },
        email: { type: 'string', format: 'email', maxLength: 120 },
        source: { type: 'string', maxLength: 60 },
        source_detail: { type: 'string', maxLength: 240 },
        message: { type: 'string', maxLength: 1200 },
        goal: { type: 'string', maxLength: 240 },
        trial_date: { type: 'string', maxLength: 60 },
        class_session_id: { type: 'integer', min: 1 },
        utm_source: { type: 'string', maxLength: 120 },
        utm_medium: { type: 'string', maxLength: 120 },
        utm_campaign: { type: 'string', maxLength: 120 },
        referral_code: { type: 'string', maxLength: 80 },
        branch_id: { type: 'string', maxLength: 60 },
    },
});

const frontDeskBody = strictBody([
    'message',
    'full_name',
    'phone',
    'email',
    'source',
    'utm_source',
    'utm_medium',
    'utm_campaign',
], {
    requiredFields: ['message'],
    fieldRules: {
        message: { type: 'string', minLength: 1, maxLength: 1200 },
        full_name: { type: 'string', maxLength: 120 },
        phone: { type: 'string', pattern: /^(?=(?:\D*\d){10}\D*$)[+\d\s().-]+$/, maxLength: 30 },
        email: { type: 'string', format: 'email', maxLength: 120 },
        source: { type: 'string', maxLength: 60 },
        utm_source: { type: 'string', maxLength: 120 },
        utm_medium: { type: 'string', maxLength: 120 },
        utm_campaign: { type: 'string', maxLength: 120 },
    },
});

let ensurePublicGrowthSchemaPromise;

const ensurePublicGrowthSchema = async () => {
    if (!ensurePublicGrowthSchemaPromise) {
        ensurePublicGrowthSchemaPromise = (async () => {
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
                CREATE UNIQUE INDEX IF NOT EXISTS idx_gyms_public_slug_unique
                ON gyms (LOWER(public_slug))
                WHERE public_slug IS NOT NULL AND public_slug <> '';
            `);

            await adminPool.query(`
                CREATE INDEX IF NOT EXISTS idx_leads_public_attribution
                ON leads (gym_id, utm_source, utm_campaign, created_at DESC);
            `);

            await adminPool.query(`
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

                CREATE INDEX IF NOT EXISTS idx_member_referrals_gym_created
                    ON member_referrals (gym_id, created_at DESC);
            `);
        })();
    }

    await ensurePublicGrowthSchemaPromise;
};

const cleanText = (value, max = 240) => String(value || '').trim().slice(0, max);

const slugify = (value) => cleanText(value, 100)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);

const normalizePhone = (value) => normalizeLocalIndianPhone(value) || String(value || '').replace(/\D/g, '').slice(-10);

const toIsoTimestamp = (value) => {
    const raw = cleanText(value, 60);
    if (!raw) return null;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const getPublicGym = async (slugOrId) => {
    await ensurePublicGrowthSchema();
    const raw = cleanText(slugOrId, 140).toLowerCase();
    const numericId = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
    const result = await pool.query(
        `SELECT id, name, city, branch_directory, public_slug, public_profile, local_seo_profile,
                referral_settings, review_settings, recurring_billing_settings,
                phone, email, address, website, support_whatsapp
         FROM gyms
         WHERE LOWER(COALESCE(public_slug, '')) = $1
            OR ($2::INTEGER IS NOT NULL AND id = $2::INTEGER)
         LIMIT 1`,
        [raw, numericId]
    );
    const gym = result.rows[0] || null;
    if (!gym) return null;

    const existingSlug = cleanText(gym.public_slug, 120);
    if (!existingSlug) {
        const generatedSlug = `${slugify(gym.name || 'gym')}-${gym.id}`;
        await pool.query('UPDATE gyms SET public_slug = $1 WHERE id = $2 AND COALESCE(public_slug, \'\') = \'\'', [generatedSlug, gym.id]);
        gym.public_slug = generatedSlug;
    }

    return gym;
};

const parseJsonObject = (value) => (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};

const buildPublicProfile = (gym) => {
    const profile = parseJsonObject(gym.public_profile);
    const seo = parseJsonObject(gym.local_seo_profile);
    const referral = parseJsonObject(gym.referral_settings);
    const review = parseJsonObject(gym.review_settings);
    const recurring = parseJsonObject(gym.recurring_billing_settings);

    return {
        id: Number(gym.id),
        name: gym.name || '',
        slug: cleanText(gym.public_slug, 120),
        city: gym.city || '',
        phone: gym.phone || '',
        email: gym.email || '',
        address: gym.address || '',
        website: gym.website || '',
        support_whatsapp: gym.support_whatsapp || '',
        headline: cleanText(profile.headline || `Train at ${gym.name || 'our gym'}`, 160),
        description: cleanText(profile.description || 'Book a trial, compare plans, and talk to the gym team directly.', 700),
        trial_cta: cleanText(profile.trial_cta || 'Book a Trial', 80),
        offer_text: cleanText(profile.offer_text || '', 180),
        seo,
        referral,
        review,
        recurring,
    };
};

const loadPublicOffer = async (gymId) => {
    const [plansResult, sessionsResult] = await Promise.all([
        pool.query(
            `SELECT id, name, price, duration_days, duration_months, description, features, color_theme, is_popular
             FROM plans
             WHERE gym_id = $1 AND deleted_at IS NULL
             ORDER BY is_popular DESC, price ASC, id ASC
             LIMIT 12`,
            [gymId]
        ),
        pool.query(
            `SELECT cs.id, cs.starts_at, cs.ends_at, cs.capacity, cs.status, cs.trainer_name,
                    ct.title, ct.category, ct.location, ct.color_theme,
                    COUNT(cb.id) FILTER (WHERE cb.status IN ('BOOKED', 'CHECKED_IN'))::INTEGER AS booked_count,
                    COUNT(cb.id) FILTER (WHERE cb.status = 'WAITLISTED')::INTEGER AS waitlist_count
             FROM class_sessions cs
             INNER JOIN class_types ct ON ct.id = cs.class_type_id AND ct.gym_id = cs.gym_id
             LEFT JOIN class_bookings cb ON cb.class_session_id = cs.id AND cb.gym_id = cs.gym_id
             WHERE cs.gym_id = $1
               AND cs.status = 'SCHEDULED'
               AND cs.starts_at >= NOW()
               AND cs.starts_at < NOW() + INTERVAL '14 days'
             GROUP BY cs.id, ct.id
             ORDER BY cs.starts_at ASC
             LIMIT 20`,
            [gymId]
        ),
    ]);

    return {
        plans: plansResult.rows.map((plan) => ({
            id: Number(plan.id),
            name: plan.name || '',
            price: Number(plan.price || 0),
            duration_days: Number(plan.duration_days || 0),
            duration_months: Number(plan.duration_months || 0),
            description: plan.description || '',
            features: Array.isArray(plan.features) ? plan.features : [],
            color_theme: plan.color_theme || 'blue',
            is_popular: Boolean(plan.is_popular),
        })),
        sessions: sessionsResult.rows.map((session) => {
            const capacity = Number(session.capacity || 0);
            const booked = Number(session.booked_count || 0);
            return {
                id: Number(session.id),
                title: session.title || '',
                category: session.category || '',
                starts_at: session.starts_at,
                ends_at: session.ends_at,
                trainer_name: session.trainer_name || '',
                location: session.location || '',
                color_theme: session.color_theme || 'indigo',
                capacity,
                booked_count: booked,
                waitlist_count: Number(session.waitlist_count || 0),
                seats_left: capacity > 0 ? Math.max(0, capacity - booked) : null,
            };
        }),
    };
};

const createAttributedLead = async (gym, payload, { frontDeskSummary = '' } = {}) => {
    const phone = normalizePhone(payload.phone);
    const trialDate = toIsoTimestamp(payload.trial_date);
    const messageParts = [
        cleanText(payload.goal, 240) ? `Goal: ${cleanText(payload.goal, 240)}` : '',
        cleanText(payload.message, 1200),
        cleanText(payload.referral_code, 80) ? `Referral: ${cleanText(payload.referral_code, 80)}` : '',
    ].filter(Boolean);
    const source = cleanText(payload.source, 60) || 'Public Page';
    const sourceDetail = cleanText(payload.source_detail || payload.public_widget_source || 'GymVault public funnel', 240);
    const status = trialDate ? 'TRIAL_BOOKED' : 'NEW';
    const priority = trialDate ? 'HIGH' : 'MEDIUM';

    const result = await pool.query(
        `INSERT INTO leads (
            gym_id, full_name, phone, email, source, status, priority, notes, next_follow_up_at, trial_date,
            source_detail, utm_source, utm_medium, utm_campaign, referral_code, public_widget_source,
            ai_front_desk_summary, branch_id, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW() + INTERVAL '4 hours', $9,
                 $10, $11, $12, $13, $14, $15, $16, COALESCE(NULLIF($17, ''), 'branch-1'), NOW())
         RETURNING id, full_name, phone, email, source, status, priority, trial_date, next_follow_up_at`,
        [
            gym.id,
            cleanText(payload.full_name, 120),
            phone,
            cleanText(payload.email, 120),
            source,
            status,
            priority,
            messageParts.join('\n').slice(0, 2000),
            trialDate,
            sourceDetail,
            cleanText(payload.utm_source, 120),
            cleanText(payload.utm_medium, 120),
            cleanText(payload.utm_campaign, 120),
            cleanText(payload.referral_code, 80),
            sourceDetail,
            cleanText(frontDeskSummary, 2000),
            cleanText(payload.branch_id, 60),
        ]
    );

    const lead = result.rows[0];
    const referralCode = cleanText(payload.referral_code, 80);
    if (lead?.id && referralCode) {
        await pool.query(
            `INSERT INTO member_referrals (gym_id, referrer_member_id, lead_id, referral_code, reward_status, reward_value, source)
             SELECT $1, m.id, $2, $3, 'PENDING', COALESCE(($4::jsonb ->> 'reward_value')::numeric, 0), 'Public Funnel'
             FROM members m
             WHERE m.gym_id = $1
               AND m.deleted_at IS NULL
               AND LOWER(COALESCE(m.referral_code, '')) = LOWER($3)
             ON CONFLICT DO NOTHING`,
            [gym.id, lead.id, referralCode, JSON.stringify(parseJsonObject(gym.referral_settings))]
        );
    }

    return lead;
};

const buildFrontDeskReply = ({ gym, offer, message }) => {
    const lower = String(message || '').toLowerCase();
    const publicProfile = buildPublicProfile(gym);
    const popularPlan = offer.plans.find((plan) => plan.is_popular) || offer.plans[0] || null;
    const nextSession = offer.sessions[0] || null;
    const bits = [];

    bits.push(`Hi, this is ${gym.name || 'the gym'} front desk. I can help with plans, trial booking, class timings, and payment next steps.`);

    if ((lower.includes('price') || lower.includes('plan') || lower.includes('fee')) && popularPlan) {
        bits.push(`A good starting plan is ${popularPlan.name} at Rs ${popularPlan.price}.`);
    }

    if ((lower.includes('trial') || lower.includes('demo') || lower.includes('visit')) && nextSession) {
        bits.push(`The next available class is ${nextSession.title} on ${new Date(nextSession.starts_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}.`);
    }

    if (publicProfile.support_whatsapp) {
        bits.push(`You can also continue on WhatsApp at ${publicProfile.support_whatsapp}.`);
    }

    bits.push('Please share your name and phone number if you want us to reserve a trial slot.');
    return bits.join(' ');
};

router.get('/gyms/:slug', async (req, res) => {
    try {
        const gym = await getPublicGym(req.params.slug);
        if (!gym) return res.status(404).json({ error: 'Gym page not found.' });

        const offer = await loadPublicOffer(gym.id);
        return res.json({ profile: buildPublicProfile(gym), ...offer });
    } catch (err) {
        console.error('PUBLIC GYM PROFILE ERROR:', err.message);
        return res.status(500).json({ error: 'Unable to load public gym page.' });
    }
});

router.post('/gyms/:slug/leads', publicLeadBody, async (req, res) => {
    try {
        const gym = await getPublicGym(req.params.slug);
        if (!gym) return res.status(404).json({ error: 'Gym page not found.' });

        const lead = await createAttributedLead(gym, req.body || {});
        return res.status(201).json({
            success: true,
            lead,
            message: lead.trial_date ? 'Trial request received. The gym team will confirm your slot.' : 'Enquiry received. The gym team will contact you shortly.',
        });
    } catch (err) {
        console.error('PUBLIC LEAD CREATE ERROR:', err.message);
        return res.status(500).json({ error: 'Unable to submit enquiry right now.' });
    }
});

router.post('/gyms/:slug/front-desk', frontDeskBody, async (req, res) => {
    try {
        const gym = await getPublicGym(req.params.slug);
        if (!gym) return res.status(404).json({ error: 'Gym page not found.' });

        const offer = await loadPublicOffer(gym.id);
        const reply = buildFrontDeskReply({ gym, offer, message: req.body?.message });
        let lead = null;
        if (cleanText(req.body?.full_name, 120) && cleanText(req.body?.phone, 30)) {
            lead = await createAttributedLead(gym, {
                ...req.body,
                source: req.body.source || 'AI Front Desk',
                source_detail: 'AI front desk conversation',
                message: req.body.message,
            }, { frontDeskSummary: reply });
        }

        return res.json({
            success: true,
            reply,
            lead,
            next_action: lead ? 'OWNER_FOLLOW_UP_CREATED' : 'ASK_CONTACT_DETAILS',
        });
    } catch (err) {
        console.error('PUBLIC FRONT DESK ERROR:', err.message);
        return res.status(500).json({ error: 'Front desk is unavailable right now.' });
    }
});

router.get('/gyms/:slug/widget.js', async (req, res) => {
    try {
        const gym = await getPublicGym(req.params.slug);
        if (!gym) return res.status(404).type('application/javascript').send('console.warn("GymVault widget: gym page not found");');

        const apiBase = `${req.protocol}://${req.get('host')}`;
        const widgetConfig = JSON.stringify({ apiBase, slug: gym.public_slug, name: gym.name || 'GymVault' });
        const script = `(() => { const cfg = ${widgetConfig}; if (document.getElementById('gymvault-lead-widget')) return; const wrap = document.createElement('div'); wrap.id = 'gymvault-lead-widget'; wrap.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;font-family:Arial,sans-serif'; wrap.innerHTML = '<button type="button" style="border:0;border-radius:999px;background:#111827;color:white;padding:13px 16px;font-weight:800;box-shadow:0 16px 40px rgba(15,23,42,.25);cursor:pointer">Book trial</button><form style="display:none;margin-top:10px;background:white;color:#111827;border:1px solid #e5e7eb;border-radius:14px;padding:12px;width:260px;box-shadow:0 20px 60px rgba(15,23,42,.22)"><strong style="display:block;margin-bottom:8px">'+cfg.name+'</strong><input name="full_name" placeholder="Name" required style="box-sizing:border-box;width:100%;margin-bottom:8px;padding:10px;border:1px solid #d1d5db;border-radius:10px"><input name="phone" placeholder="Phone" required style="box-sizing:border-box;width:100%;margin-bottom:8px;padding:10px;border:1px solid #d1d5db;border-radius:10px"><input name="goal" placeholder="Goal" style="box-sizing:border-box;width:100%;margin-bottom:8px;padding:10px;border:1px solid #d1d5db;border-radius:10px"><button style="width:100%;border:0;border-radius:10px;background:#16a34a;color:white;padding:10px;font-weight:800">Send</button><p data-msg style="font-size:12px;margin:8px 0 0;color:#64748b"></p></form>'; const btn = wrap.querySelector('button'); const form = wrap.querySelector('form'); const msg = wrap.querySelector('[data-msg]'); btn.addEventListener('click', () => { form.style.display = form.style.display === 'none' ? 'block' : 'none'; }); form.addEventListener('submit', async (event) => { event.preventDefault(); msg.textContent = 'Sending...'; const data = Object.fromEntries(new FormData(form).entries()); data.source = 'Website Widget'; data.source_detail = location.hostname; data.utm_source = new URLSearchParams(location.search).get('utm_source') || 'website'; data.utm_medium = new URLSearchParams(location.search).get('utm_medium') || 'widget'; data.utm_campaign = new URLSearchParams(location.search).get('utm_campaign') || ''; const response = await fetch(cfg.apiBase + '/api/public/gyms/' + encodeURIComponent(cfg.slug) + '/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); msg.textContent = response.ok ? 'Done. The gym team will contact you.' : 'Could not send right now.'; if (response.ok) form.reset(); }); document.body.appendChild(wrap); })();`;
        return res.type('application/javascript').send(script);
    } catch (err) {
        console.error('PUBLIC WIDGET ERROR:', err.message);
        return res.status(500).type('application/javascript').send('console.warn("GymVault widget unavailable");');
    }
});

module.exports = router;
module.exports.ensurePublicGrowthSchema = ensurePublicGrowthSchema;