const { pool } = require('../../backend/config/db');
const { getGymTimezone, DEFAULT_GYM_TIMEZONE } = require('../../backend/utils/gymTime');
const { sendPushToGym, sendPushToUsers } = require('../../backend/routes/push');
const { buildTemplateBodyVariables, normalizeLocalIndianPhone } = require('../../backend/utils/msg91');
const {
    ensureWhatsAppDeliverySchema,
    getRecentMetaSuppressionRecipients,
    sendTrackedWhatsAppTemplate,
} = require('../../backend/utils/whatsappDelivery');

const AUTOMATION_SLOTS = [
    { key: 'MORNING', startHour: 9, endHour: 11 },
    { key: 'AFTERNOON', startHour: 13, endHour: 15 },
    { key: 'EVENING', startHour: 18, endHour: 20 },
];

const PUSH_ROLES = ['OWNER', 'STAFF'];
const MEMBER_ROLE = 'MEMBER';
const MEMBER_APP_URL = '/login';
const DEFAULT_AUTOMATION_MESSAGE_TEMPLATES = {
    SETUP_FOCUS: {
        title: 'Your next move is obvious',
        body: '{{setup_hint}}',
    },
    LEAD_SPRINT: {
        title: 'Lead queue is warm',
        body: '{{count}} follow-up {{lead_label}} {{are_is}} ready today. A quick callback sprint before the day gets noisy can turn curiosity into walk-ins.',
    },
    TRIAL_TODAY: {
        title: 'Trial floor is warm today',
        body: '{{count}} {{lead_label}} {{has_have}} a trial booked today. Prep the welcome call and front-desk handoff before they arrive.',
    },
    OWNER_DIGEST: {
        title: 'GymVault morning digest',
        body: '{{renewals}} renewals, {{dues}} dues, {{leads}} follow-ups, {{low_stock}} low-stock products, {{suspicious}} suspicious entries, and {{payroll}} payroll approvals need attention today.',
    },
    REVENUE_LEAKAGE: {
        title: 'Revenue leakage radar',
        body: '{{count}} leakage {{issue_label}} detected today. Open Automation to clear dues, stock, attendance, and payroll gaps before they compound.',
    },
    RENEWAL_RADAR: {
        title: 'Renewals are within reach',
        body: '{{count}} {{membership_label}} {{enter_label}} the final 3-day window today. One crisp follow-up can lock revenue before the day slips away.',
    },
    RENEWAL_WEEK: {
        title: 'Renewal week just opened',
        body: '{{count}} {{member_label}} {{are_is}} now inside renewal week. Get ahead of the rush and make the rejoin decision feel easy.',
    },
    ATTENDANCE_PULSE: {
        title: 'The floor could use a lift',
        body: '{{today_checkins}} check-ins so far against a {{avg_daily}}/day recent rhythm. One story, one class ping, or one comeback call can still lift the evening rush.',
    },
    COLLECTIONS_PUSH: {
        title: 'Collections are still on the table',
        body: '{{due_amount}} is still waiting across {{due_members}} {{account_label}}. Tonight is a clean window to recover dues while intent is still warm.',
    },
    WINBACK_LIST: {
        title: 'Your comeback list is ready',
        body: '{{count}} {{member_label}} {{have_has}} been quiet for 10+ days. A smart nudge tonight can wake up stalled routines before they go cold.',
    },
    MEMBER_RENEWAL: {
        title: 'Your plan is almost out of reps',
        body: '{{first_name}}, {{gym_name}} access wraps in {{days_left}} {{day_label}}. Renew today and keep your streak moving, not paused.',
    },
    MEMBER_DUE: {
        title: 'A quick clear-up keeps you moving',
        body: '{{first_name}}, {{amount_due}} is still pending on your plan. Clear it today and keep your next entry smooth.',
    },
    MEMBER_COMEBACK: {
        title: 'Your spot is still warm',
        body: '{{first_name}}, it has been {{days_inactive}} days since your last workout. One session today can flip the whole week back in your favour.',
    },
};
const DEFAULT_AUTOMATION_SETTINGS = {
    automation_enabled: true,
    owner_staff_enabled: true,
    member_push_enabled: true,
    whatsapp_autopilot_enabled: false,
    owner_digest_enabled: true,
    leakage_detector_enabled: true,
    staff_task_autopilot_enabled: true,
    whatsapp_daily_limit: 25,
    whatsapp_quiet_hours: { start: '21:00', end: '09:00' },
    owner_staff_slots: {
        MORNING: true,
        AFTERNOON: true,
        EVENING: true,
    },
    member_slots: {
        MORNING: true,
        AFTERNOON: false,
        EVENING: true,
    },
    owner_staff_daily_limit: 3,
    member_daily_limit: 50,
    member_max_per_slot: 25,
    message_templates: DEFAULT_AUTOMATION_MESSAGE_TEMPLATES,
};

let ensureAutomationSchemaPromise;
let automationRunPromise;

const toInt = (value) => Number.parseInt(value, 10) || 0;
const toNumber = (value) => Number.parseFloat(value) || 0;
const pluralize = (count, singular, plural = `${singular}s`) => (count === 1 ? singular : plural);
const firstName = (fullName) => String(fullName || '').trim().split(/\s+/)[0] || 'Champion';

const formatCurrency = (amount, currencyCode = 'INR') => {
    const value = Math.max(0, Math.round(toNumber(amount)));
    const code = String(currencyCode || 'INR').trim().toUpperCase() || 'INR';
    try {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: code,
            maximumFractionDigits: 0,
        }).format(value);
    } catch (_err) {
        return `${code} ${value}`;
    }
};

const normalizeAutomationSettings = (value) => {
    const raw = value && typeof value === 'object' ? value : {};
    return {
        automation_enabled: raw.automation_enabled !== false,
        owner_staff_enabled: raw.owner_staff_enabled !== false,
        member_push_enabled: raw.member_push_enabled !== false,
        whatsapp_autopilot_enabled: raw.whatsapp_autopilot_enabled === true,
        owner_digest_enabled: raw.owner_digest_enabled !== false,
        leakage_detector_enabled: raw.leakage_detector_enabled !== false,
        staff_task_autopilot_enabled: raw.staff_task_autopilot_enabled !== false,
        whatsapp_daily_limit: Math.min(250, Math.max(1, toInt(raw.whatsapp_daily_limit) || DEFAULT_AUTOMATION_SETTINGS.whatsapp_daily_limit)),
        whatsapp_quiet_hours: {
            start: /^\d{2}:\d{2}$/.test(String(raw.whatsapp_quiet_hours?.start || '')) ? raw.whatsapp_quiet_hours.start : DEFAULT_AUTOMATION_SETTINGS.whatsapp_quiet_hours.start,
            end: /^\d{2}:\d{2}$/.test(String(raw.whatsapp_quiet_hours?.end || '')) ? raw.whatsapp_quiet_hours.end : DEFAULT_AUTOMATION_SETTINGS.whatsapp_quiet_hours.end,
        },
        owner_staff_slots: {
            ...DEFAULT_AUTOMATION_SETTINGS.owner_staff_slots,
            ...(raw.owner_staff_slots && typeof raw.owner_staff_slots === 'object' ? raw.owner_staff_slots : {}),
        },
        member_slots: {
            ...DEFAULT_AUTOMATION_SETTINGS.member_slots,
            ...(raw.member_slots && typeof raw.member_slots === 'object' ? raw.member_slots : {}),
        },
        owner_staff_daily_limit: Math.min(3, Math.max(1, toInt(raw.owner_staff_daily_limit) || DEFAULT_AUTOMATION_SETTINGS.owner_staff_daily_limit)),
        member_daily_limit: Math.min(500, Math.max(1, toInt(raw.member_daily_limit) || DEFAULT_AUTOMATION_SETTINGS.member_daily_limit)),
        member_max_per_slot: Math.min(100, Math.max(1, toInt(raw.member_max_per_slot) || DEFAULT_AUTOMATION_SETTINGS.member_max_per_slot)),
        message_templates: Object.fromEntries(Object.entries(DEFAULT_AUTOMATION_MESSAGE_TEMPLATES).map(([templateKey, defaults]) => {
            const source = raw.message_templates && typeof raw.message_templates === 'object' && raw.message_templates[templateKey] && typeof raw.message_templates[templateKey] === 'object'
                ? raw.message_templates[templateKey]
                : {};
            return [templateKey, {
                title: typeof source.title === 'string' && source.title.trim() ? source.title : defaults.title,
                body: typeof source.body === 'string' && source.body.trim() ? source.body : defaults.body,
            }];
        })),
    };
};

const mergeAutomationSettings = (baseValue, overrideValue) => {
    const base = normalizeAutomationSettings(baseValue);
    const override = overrideValue && typeof overrideValue === 'object' ? overrideValue : {};
    return normalizeAutomationSettings({
        ...base,
        ...override,
        owner_staff_slots: {
            ...base.owner_staff_slots,
            ...(override.owner_staff_slots && typeof override.owner_staff_slots === 'object' ? override.owner_staff_slots : {}),
        },
        member_slots: {
            ...base.member_slots,
            ...(override.member_slots && typeof override.member_slots === 'object' ? override.member_slots : {}),
        },
        message_templates: {
            ...base.message_templates,
            ...(override.message_templates && typeof override.message_templates === 'object' ? override.message_templates : {}),
        },
    });
};

const interpolateAutomationTemplate = (template, variables = {}) => String(template || '').replace(/{{\s*([a-z0-9_]+)\s*}}/gi, (_match, key) => {
    const value = variables[key];
    return value == null ? '' : String(value);
});

const buildAutomationMessage = ({ settings, key, variables = {} }) => {
    const templates = settings?.message_templates || DEFAULT_AUTOMATION_MESSAGE_TEMPLATES;
    const template = templates[key] || DEFAULT_AUTOMATION_MESSAGE_TEMPLATES[key] || { title: '', body: '' };
    return {
        title: interpolateAutomationTemplate(template.title, variables).trim(),
        body: interpolateAutomationTemplate(template.body, variables).trim(),
    };
};

const isSlotEnabled = (slotMap, slotKey) => slotMap?.[slotKey] !== false;

const getLocalTimeContext = (timezone) => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || DEFAULT_GYM_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
    const parts = Object.fromEntries(formatter.formatToParts(new Date()).map((part) => [part.type, part.value]));

    return {
        localDate: `${parts.year}-${parts.month}-${parts.day}`,
        localHour: toInt(parts.hour),
        localMinute: toInt(parts.minute),
        currentTime: `${parts.hour}:${parts.minute}`,
    };
};

const getActiveSlot = (localHour) => AUTOMATION_SLOTS.find((slot) => localHour >= slot.startHour && localHour < slot.endHour) || null;

const normalizeSlotKey = (value) => {
    const key = String(value || '').trim().toUpperCase();
    return AUTOMATION_SLOTS.find((slot) => slot.key === key) || null;
};

const ensureAutomationSchema = async () => {
    if (!ensureAutomationSchemaPromise) {
        ensureAutomationSchemaPromise = pool.query(`
            CREATE TABLE IF NOT EXISTS platform_settings (
                id INTEGER PRIMARY KEY,
                maintenance_mode BOOLEAN DEFAULT FALSE,
                maintenance_message TEXT DEFAULT '',
                feature_flags JSONB DEFAULT '{"support": true, "attendance": true, "billing": true}'::jsonb,
                automation_settings JSONB DEFAULT '{"owner_staff_enabled": true, "member_push_enabled": true, "owner_staff_slots": {"MORNING": true, "AFTERNOON": true, "EVENING": true}, "member_slots": {"MORNING": true, "AFTERNOON": false, "EVENING": true}, "member_max_per_slot": 25}'::jsonb,
                support_profile JSONB DEFAULT '{"phone":"+91 00000 00000","email":"support@gymvault.com","whatsapp":"+91 00000 00000","about":"GymVault helps gym owners run operations with fast, reliable support.","address":"Head Office, India","timings":"Mon-Sat · 9:00 AM to 7:00 PM IST"}'::jsonb,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS notification_automation_log (
                id               SERIAL PRIMARY KEY,
                gym_id           INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                local_date       DATE NOT NULL,
                slot_key         VARCHAR(30) NOT NULL,
                automation_key   VARCHAR(60) NOT NULL,
                notification_id  INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
                title            VARCHAR(200) NOT NULL,
                message          TEXT NOT NULL,
                context_snapshot JSONB DEFAULT '{}'::jsonb,
                push_sent_count  INTEGER DEFAULT 0,
                created_at       TIMESTAMPTZ DEFAULT NOW(),
                UNIQUE (gym_id, local_date, slot_key)
            );
            CREATE TABLE IF NOT EXISTS member_notification_automation_log (
                id               SERIAL PRIMARY KEY,
                gym_id           INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                member_id        INTEGER REFERENCES members(id) ON DELETE CASCADE,
                local_date       DATE NOT NULL,
                slot_key         VARCHAR(30) NOT NULL,
                automation_key   VARCHAR(60) NOT NULL,
                title            VARCHAR(200) NOT NULL,
                message          TEXT NOT NULL,
                push_sent_count  INTEGER DEFAULT 0,
                created_at       TIMESTAMPTZ DEFAULT NOW(),
                UNIQUE (gym_id, member_id, local_date)
            );
            CREATE TABLE IF NOT EXISTS member_whatsapp_automation_log (
                id               SERIAL PRIMARY KEY,
                gym_id           INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                member_id        INTEGER REFERENCES members(id) ON DELETE CASCADE,
                local_date       DATE NOT NULL,
                slot_key         VARCHAR(30) NOT NULL,
                automation_key   VARCHAR(60) NOT NULL,
                template_key     VARCHAR(60) DEFAULT '',
                status           VARCHAR(30) DEFAULT 'QUEUED',
                message          TEXT DEFAULT '',
                delivery_log_id  INTEGER,
                created_at       TIMESTAMPTZ DEFAULT NOW(),
                UNIQUE (gym_id, member_id, local_date, automation_key)
            );
            CREATE TABLE IF NOT EXISTS revenue_leakage_findings (
                id             SERIAL PRIMARY KEY,
                gym_id         INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
                local_date     DATE NOT NULL,
                leakage_key    VARCHAR(80) NOT NULL,
                source_ref     VARCHAR(120) DEFAULT '',
                title          VARCHAR(200) NOT NULL,
                message        TEXT NOT NULL,
                severity       VARCHAR(20) DEFAULT 'MEDIUM',
                amount         NUMERIC(12, 2) DEFAULT 0,
                status         VARCHAR(20) DEFAULT 'OPEN',
                staff_task_id  INTEGER REFERENCES staff_tasks(id) ON DELETE SET NULL,
                created_at     TIMESTAMPTZ DEFAULT NOW(),
                resolved_at    TIMESTAMPTZ,
                UNIQUE (gym_id, local_date, leakage_key, source_ref)
            );
            CREATE INDEX IF NOT EXISTS idx_notification_automation_log_gym_date ON notification_automation_log(gym_id, local_date DESC);
            CREATE INDEX IF NOT EXISTS idx_notification_automation_log_created_at ON notification_automation_log(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_member_notification_automation_log_gym_date ON member_notification_automation_log(gym_id, local_date DESC);
            CREATE INDEX IF NOT EXISTS idx_member_notification_automation_log_member_date ON member_notification_automation_log(member_id, local_date DESC);
            CREATE INDEX IF NOT EXISTS idx_member_whatsapp_automation_log_gym_date ON member_whatsapp_automation_log(gym_id, local_date DESC);
            CREATE INDEX IF NOT EXISTS idx_revenue_leakage_findings_gym_date ON revenue_leakage_findings(gym_id, local_date DESC, status);
            ALTER TABLE platform_settings
            ADD COLUMN IF NOT EXISTS automation_settings JSONB
            DEFAULT '{"owner_staff_enabled": true, "member_push_enabled": true, "owner_staff_slots": {"MORNING": true, "AFTERNOON": true, "EVENING": true}, "member_slots": {"MORNING": true, "AFTERNOON": false, "EVENING": true}, "member_max_per_slot": 25}'::jsonb;
            ALTER TABLE gyms
            ADD COLUMN IF NOT EXISTS notification_automation_settings JSONB DEFAULT '{}'::jsonb;
            INSERT INTO platform_settings (id)
            VALUES (1)
            ON CONFLICT (id) DO NOTHING;
        `);
    }

    await ensureAutomationSchemaPromise;
};

const getPlatformAutomationSettings = async () => {
    const result = await pool.query('SELECT automation_settings FROM platform_settings WHERE id = 1 LIMIT 1').catch(() => ({ rows: [] }));
    return normalizeAutomationSettings(result.rows[0]?.automation_settings);
};

const getGymMetrics = async (gymId, timezone) => {
    const result = await pool.query(
        `WITH latest_due AS (
            SELECT DISTINCT ON (p.user_id)
                p.user_id,
                COALESCE(p.amount_due, 0) AS amount_due
            FROM payments p
            WHERE p.gym_id = $1
              AND p.deleted_at IS NULL
            ORDER BY p.user_id, p.payment_date DESC NULLS LAST, p.id DESC
        )
        SELECT
            COALESCE((
                SELECT COUNT(DISTINCT ms.member_id)::INT
                FROM memberships ms
                WHERE ms.gym_id = $1
                  AND ms.deleted_at IS NULL
                  AND ms.status = 'ACTIVE'
                  AND ms.end_date BETWEEN timezone($2, NOW())::date AND (timezone($2, NOW())::date + 3)
            ), 0) AS expiring_3d_count,
            COALESCE((
                SELECT COUNT(DISTINCT ms.member_id)::INT
                FROM memberships ms
                WHERE ms.gym_id = $1
                  AND ms.deleted_at IS NULL
                  AND ms.status = 'ACTIVE'
                  AND ms.end_date BETWEEN timezone($2, NOW())::date AND (timezone($2, NOW())::date + 7)
            ), 0) AS expiring_7d_count,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM latest_due ld
                WHERE ld.amount_due > 0
            ), 0) AS due_members_count,
            COALESCE((
                SELECT ROUND(SUM(ld.amount_due), 2)
                FROM latest_due ld
                WHERE ld.amount_due > 0
            ), 0) AS total_due_amount,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM members m
                WHERE m.gym_id = $1
                  AND m.deleted_at IS NULL
                  AND timezone($2, COALESCE(m.last_visit, m.created_at))::date <= (timezone($2, NOW())::date - 10)
            ), 0) AS inactive_10d_count,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM leads l
                WHERE l.gym_id = $1
                  AND COALESCE(UPPER(l.status), 'NEW') NOT IN ('LOST', 'CONVERTED')
                  AND l.next_follow_up_at IS NOT NULL
                  AND timezone($2, l.next_follow_up_at) <= timezone($2, NOW())
            ), 0) AS due_leads_count,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM attendance a
                WHERE a.gym_id = $1
                  AND a.deleted_at IS NULL
                  AND timezone($2, a.check_in_time)::date = timezone($2, NOW())::date
            ), 0) AS today_checkins,
            COALESCE((
                SELECT ROUND(AVG(day_count)::numeric, 1)
                FROM (
                    SELECT timezone($2, a.check_in_time)::date AS local_day, COUNT(*)::INT AS day_count
                    FROM attendance a
                    WHERE a.gym_id = $1
                      AND a.deleted_at IS NULL
                      AND timezone($2, a.check_in_time)::date >= (timezone($2, NOW())::date - 7)
                      AND timezone($2, a.check_in_time)::date < timezone($2, NOW())::date
                    GROUP BY timezone($2, a.check_in_time)::date
                ) daily_counts
            ), 0) AS avg_daily_checkins_7d,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM plans p
                WHERE p.gym_id = $1
                  AND p.deleted_at IS NULL
            ), 0) AS active_plans_count,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM members m
                WHERE m.gym_id = $1
                  AND m.deleted_at IS NULL
            ), 0) AS members_count,
            COALESCE((
                SELECT COUNT(*)::INT
                FROM leads l
                WHERE l.gym_id = $1
                  AND l.trial_date IS NOT NULL
                  AND timezone($2, l.trial_date)::date = timezone($2, NOW())::date
                  AND COALESCE(UPPER(l.status), 'NEW') NOT IN ('LOST', 'CONVERTED')
                        ), 0) AS trials_today_count,
                        COALESCE((
                                SELECT COUNT(*)::INT
                                FROM pos_products pp
                                WHERE pp.gym_id = $1
                                    AND pp.deleted_at IS NULL
                                    AND COALESCE(pp.track_stock, TRUE) = TRUE
                                    AND pp.stock_qty > 0
                                    AND pp.stock_qty <= pp.low_stock_threshold
                        ), 0) AS low_stock_count,
                        COALESCE((
                                SELECT COUNT(*)::INT
                                FROM attendance a
                                WHERE a.gym_id = $1
                                    AND a.deleted_at IS NULL
                                    AND COALESCE(a.is_suspicious, FALSE) = TRUE
                                    AND timezone($2, a.check_in_time)::date = timezone($2, NOW())::date
                        ), 0) AS suspicious_attendance_count,
                        COALESCE((
                                SELECT COUNT(*)::INT
                                FROM payroll_entries pe
                                WHERE pe.gym_id = $1
                                    AND COALESCE(UPPER(pe.status), 'PENDING_APPROVAL') = 'PENDING_APPROVAL'
                        ), 0) AS pending_payroll_count,
                        COALESCE((
                                SELECT COUNT(*)::INT
                                FROM members m
                                WHERE m.gym_id = $1
                                    AND m.deleted_at IS NULL
                                    AND m.date_of_birth IS NOT NULL
                                    AND TO_CHAR(m.date_of_birth, 'MM-DD') = TO_CHAR(timezone($2, NOW())::date, 'MM-DD')
                        ), 0) AS birthday_count`,
        [gymId, timezone]
    );

    return result.rows[0] || {};
};

const buildSetupNudge = (metrics, settings) => {
    const plansCount = toInt(metrics.active_plans_count);
    const membersCount = toInt(metrics.members_count);
    if (plansCount > 0 && membersCount > 0) return null;

    const setupHint = plansCount === 0
        ? 'No plans are live yet. Set up one sharp starter plan this morning so every walk-in has a clear yes-path.'
        : 'Your plan shelf is ready. Add the next few members today so the dashboard starts compounding with real data.';
    const message = buildAutomationMessage({
        settings,
        key: 'SETUP_FOCUS',
        variables: {
            setup_hint: setupHint,
            plans_count: plansCount,
            members_count: membersCount,
        },
    });

    return {
        key: 'SETUP_FOCUS',
        title: message.title,
        body: message.body,
        url: plansCount === 0 ? '/plans' : '/members',
    };
};

const buildLeadNudge = (metrics, settings) => {
    const dueLeads = toInt(metrics.due_leads_count);
    if (dueLeads <= 0) return null;

    const message = buildAutomationMessage({
        settings,
        key: 'LEAD_SPRINT',
        variables: {
            count: dueLeads,
            lead_label: pluralize(dueLeads, 'lead'),
            are_is: dueLeads === 1 ? 'is' : 'are',
        },
    });

    return {
        key: 'LEAD_SPRINT',
        title: message.title,
        body: message.body,
        url: '/dashboard',
    };
};

const buildTrialTodayNudge = (metrics, settings) => {
    const count = toInt(metrics.trials_today_count);
    if (count <= 0) return null;

    const message = buildAutomationMessage({
        settings,
        key: 'TRIAL_TODAY',
        variables: {
            count,
            lead_label: pluralize(count, 'lead'),
            has_have: count === 1 ? 'has' : 'have',
        },
    });

    if (!message) {
        return {
            key: 'TRIAL_TODAY',
            title: `${count} trial${count > 1 ? 's' : ''} today`,
            body: `${count} ${pluralize(count, 'lead')} ${count === 1 ? 'has a' : 'have'} trial booked today. Be ready!`,
            url: '/dashboard',
        };
    }

    return {
        key: 'TRIAL_TODAY',
        title: message.title,
        body: message.body,
        url: '/dashboard',
    };
};

const buildRenewalNudge = (count, variant = 'FINAL_3_DAYS', settings) => {
    const total = toInt(count);
    if (total <= 0) return null;

    if (variant === 'FINAL_3_DAYS') {
        const message = buildAutomationMessage({
            settings,
            key: 'RENEWAL_RADAR',
            variables: {
                count: total,
                membership_label: pluralize(total, 'membership'),
                enter_label: total === 1 ? 'enters' : 'enter',
            },
        });
        return {
            key: 'RENEWAL_RADAR',
            title: message.title,
            body: message.body,
            url: '/members',
        };
    }

    const message = buildAutomationMessage({
        settings,
        key: 'RENEWAL_WEEK',
        variables: {
            count: total,
            member_label: pluralize(total, 'member'),
            are_is: total === 1 ? 'is' : 'are',
        },
    });

    return {
        key: 'RENEWAL_WEEK',
        title: message.title,
        body: message.body,
        url: '/members',
    };
};

const buildAttendancePulse = (metrics, settings) => {
    const todayCheckins = toInt(metrics.today_checkins);
    const avgDaily = Math.round(toNumber(metrics.avg_daily_checkins_7d));
    if (avgDaily < 8) return null;

    const softFloor = Math.max(4, Math.floor(avgDaily * 0.6));
    if (todayCheckins >= softFloor) return null;

    const message = buildAutomationMessage({
        settings,
        key: 'ATTENDANCE_PULSE',
        variables: {
            today_checkins: todayCheckins,
            avg_daily: avgDaily,
        },
    });

    return {
        key: 'ATTENDANCE_PULSE',
        title: message.title,
        body: message.body,
        url: '/attendance',
    };
};

const buildCollectionsNudge = (metrics, currency, settings) => {
    const dueMembers = toInt(metrics.due_members_count);
    const totalDue = toNumber(metrics.total_due_amount);
    if (dueMembers <= 0 || totalDue <= 0) return null;

    const message = buildAutomationMessage({
        settings,
        key: 'COLLECTIONS_PUSH',
        variables: {
            due_amount: formatCurrency(totalDue, currency),
            due_members: dueMembers,
            account_label: pluralize(dueMembers, 'account'),
        },
    });

    return {
        key: 'COLLECTIONS_PUSH',
        title: message.title,
        body: message.body,
        url: '/payments',
    };
};

const buildWinbackNudge = (metrics, settings) => {
    const inactiveCount = toInt(metrics.inactive_10d_count);
    if (inactiveCount < 3) return null;

    const message = buildAutomationMessage({
        settings,
        key: 'WINBACK_LIST',
        variables: {
            count: inactiveCount,
            member_label: pluralize(inactiveCount, 'member'),
            have_has: inactiveCount === 1 ? 'has' : 'have',
        },
    });

    return {
        key: 'WINBACK_LIST',
        title: message.title,
        body: message.body,
        url: '/members',
    };
};

const pickInternalNotificationCandidate = ({ slot, metrics, gym, settings, leakageFindings = [] }) => {
    if (!slot) return null;

    if (slot.key === 'MORNING') {
        return (
            buildOwnerDigest(metrics, settings) ||
            buildSetupNudge(metrics, settings) ||
            buildTrialTodayNudge(metrics, settings) ||
            buildLeadNudge(metrics, settings) ||
            buildRenewalNudge(metrics.expiring_3d_count, 'FINAL_3_DAYS', settings) ||
            buildCollectionsNudge(metrics, gym.currency, settings) ||
            buildWinbackNudge(metrics, settings)
        );
    }

    if (slot.key === 'AFTERNOON') {
        return (
            buildRevenueLeakageNudge(leakageFindings, settings) ||
            buildAttendancePulse(metrics, settings) ||
            buildRenewalNudge(metrics.expiring_7d_count, 'WEEK', settings) ||
            buildLeadNudge(metrics, settings) ||
            buildWinbackNudge(metrics, settings)
        );
    }

    return (
        buildRevenueLeakageNudge(leakageFindings, settings) ||
        buildCollectionsNudge(metrics, gym.currency, settings) ||
        buildWinbackNudge(metrics, settings) ||
        buildRenewalNudge(metrics.expiring_3d_count, 'FINAL_3_DAYS', settings)
    );
};

const findTaskAssignee = async (gymId) => {
    const result = await pool.query(
        `SELECT id
         FROM users
         WHERE gym_id = $1
           AND UPPER(COALESCE(role, '')) <> 'OWNER'
           AND COALESCE(is_active, TRUE) = TRUE
         ORDER BY CASE UPPER(COALESCE(staff_role, ''))
             WHEN 'MANAGER' THEN 0
             WHEN 'RECEPTION' THEN 1
             WHEN 'ACCOUNTANT' THEN 2
             ELSE 3
         END, id ASC
         LIMIT 1`,
        [gymId]
    );
    return result.rows[0]?.id || null;
};

const upsertLeakageFindingsAndTasks = async ({ gym, localDate, findings, settings }) => {
    if (!settings.leakage_detector_enabled || findings.length === 0) {
        return { findingsCreated: 0, tasksCreated: 0 };
    }

    let findingsCreated = 0;
    let tasksCreated = 0;
    const assigneeId = settings.staff_task_autopilot_enabled ? await findTaskAssignee(gym.id) : null;

    for (const finding of findings) {
        const sourceRef = `${localDate}`;
        const inserted = await pool.query(
            `INSERT INTO revenue_leakage_findings (gym_id, local_date, leakage_key, source_ref, title, message, severity, amount)
             VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (gym_id, local_date, leakage_key, source_ref) DO NOTHING
             RETURNING id`,
            [gym.id, localDate, finding.key, sourceRef, finding.title, finding.message, finding.severity, finding.amount]
        );
        if (inserted.rows.length > 0) findingsCreated += 1;

        if (!assigneeId) continue;
        const marker = `[AUTO:${finding.key}:${localDate}]`;
        const existingTask = await pool.query(
            `SELECT id
             FROM staff_tasks
             WHERE gym_id = $1
               AND description LIKE $2
               AND COALESCE(status, 'OPEN') NOT IN ('COMPLETED', 'CANCELLED')
             LIMIT 1`,
            [gym.id, `%${marker}%`]
        );
        if (existingTask.rows.length > 0) continue;

        const task = await pool.query(
            `INSERT INTO staff_tasks (gym_id, branch_id, assigned_to, title, description, category, priority, status, due_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', NOW() + INTERVAL '1 day')
             RETURNING id`,
            [
                gym.id,
                'branch-1',
                assigneeId,
                finding.title,
                `${finding.message}\n\n${marker}`,
                finding.category || 'OTHER',
                finding.severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
            ]
        );
        tasksCreated += 1;
        await pool.query(
            `UPDATE revenue_leakage_findings
             SET staff_task_id = $5
             WHERE gym_id = $1 AND local_date = $2::date AND leakage_key = $3 AND source_ref = $4`,
            [gym.id, localDate, finding.key, sourceRef, task.rows[0]?.id || null]
        ).catch(() => {});
    }

    return { findingsCreated, tasksCreated };
};

const createNotificationAndLog = async ({ gymId, localDate, slotKey, candidate, metrics }) => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const logInsert = await client.query(
            `INSERT INTO notification_automation_log (gym_id, local_date, slot_key, automation_key, title, message, context_snapshot)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
             ON CONFLICT (gym_id, local_date, slot_key) DO NOTHING
             RETURNING id`,
            [
                gymId,
                localDate,
                slotKey,
                candidate.key,
                candidate.title,
                candidate.body,
                JSON.stringify({ url: candidate.url, metrics }),
            ]
        );

        if (logInsert.rows.length === 0) {
            await client.query('ROLLBACK');
            return { skipped: 'already-sent' };
        }

        const notificationInsert = await client.query(
            `INSERT INTO notifications (gym_id, title, message)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [gymId, candidate.title, candidate.body]
        );

        await client.query(
            `UPDATE notification_automation_log
             SET notification_id = $2
             WHERE id = $1`,
            [logInsert.rows[0].id, notificationInsert.rows[0].id]
        );

        await client.query('COMMIT');
        return { logId: logInsert.rows[0].id, notificationId: notificationInsert.rows[0].id };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
};

const getInternalAutomationCountForDay = async (gymId, localDate) => {
    const result = await pool.query(
        `SELECT COUNT(*)::INT AS total
         FROM notification_automation_log
         WHERE gym_id = $1
           AND local_date = $2::date`,
        [gymId, localDate]
    );
    return toInt(result.rows[0]?.total);
};

const getMemberAutomationCountForDay = async (gymId, localDate) => {
    const result = await pool.query(
        `SELECT COUNT(*)::INT AS total
         FROM member_notification_automation_log
         WHERE gym_id = $1
           AND local_date = $2::date`,
        [gymId, localDate]
    );
    return toInt(result.rows[0]?.total);
};

const getApprovedWhatsappTemplates = async (gymId) => {
    const result = await pool.query(
        `SELECT template_key, title, whatsapp_text, whatsapp_template_name, whatsapp_template_language
         FROM gym_message_templates
         WHERE gym_id = $1
           AND is_active = TRUE
           AND UPPER(COALESCE(whatsapp_template_status, '')) = 'APPROVED'
           AND COALESCE(whatsapp_template_name, '') <> ''`,
        [gymId]
    );
    return new Map(result.rows.map((template) => [String(template.template_key || '').trim().toUpperCase(), template]));
};

const pickWhatsappTemplate = (templates, keys) => keys.map((key) => templates.get(key)).find(Boolean) || null;

const getWhatsappRecipients = async ({ gymId, timezone, localDate, automationKey, criteria, limit }) => {
    const result = await pool.query(
        `WITH latest_membership AS (
            SELECT DISTINCT ON (ms.member_id)
                ms.member_id,
                ms.status,
                ms.end_date,
                p.name AS plan_name
            FROM memberships ms
            LEFT JOIN plans p ON p.id = ms.plan_id
            WHERE ms.gym_id = $1 AND ms.deleted_at IS NULL
            ORDER BY ms.member_id, ms.end_date DESC NULLS LAST, ms.created_at DESC
        ), latest_due AS (
            SELECT DISTINCT ON (p.user_id)
                p.user_id,
                COALESCE(p.amount_due, 0) AS amount_due
            FROM payments p
            WHERE p.gym_id = $1 AND p.deleted_at IS NULL
            ORDER BY p.user_id, p.payment_date DESC NULLS LAST, p.id DESC
        )
        SELECT
            m.id,
            m.full_name,
            m.phone,
            lm.plan_name,
            COALESCE(lm.status, 'UNPAID') AS membership_status,
            COALESCE(lm.end_date - $2::date, 0)::INT AS days_to_expiry,
            COALESCE(ld.amount_due, 0)::NUMERIC(10, 2) AS amount_due,
            ($2::date - timezone($3, COALESCE(m.last_visit, m.created_at))::date)::INT AS days_inactive
        FROM members m
        LEFT JOIN latest_membership lm ON lm.member_id = m.id
        LEFT JOIN latest_due ld ON ld.user_id = m.id
        WHERE m.gym_id = $1
          AND m.deleted_at IS NULL
          AND RIGHT(REGEXP_REPLACE(COALESCE(m.phone, ''), '\\D', '', 'g'), 10) <> ''
          AND NOT EXISTS (
              SELECT 1 FROM member_whatsapp_automation_log log
              WHERE log.gym_id = $1
                AND log.member_id = m.id
                AND log.local_date = $2::date
                AND log.automation_key = $4
          )
          AND ${criteria}
        ORDER BY COALESCE(ld.amount_due, 0) DESC, COALESCE(lm.end_date, NOW()::date) ASC, m.full_name ASC
        LIMIT $5`,
        [gymId, localDate, timezone, automationKey, limit]
    );
    return result.rows;
};

const sendWhatsappAutopilot = async ({ gym, timezone, localDate, slot, settings, localContext }) => {
    if (!settings.whatsapp_autopilot_enabled || isWithinQuietHours(localContext.currentTime, settings.whatsapp_quiet_hours)) {
        return { sent: 0, failed: 0, skipped: 1 };
    }

    await ensureWhatsAppDeliverySchema();
    const gymConfig = await pool.query(
        `SELECT name, messaging_whatsapp_number, messaging_whatsapp_status, bulk_monthly_limit
         FROM gyms WHERE id = $1 LIMIT 1`,
        [gym.id]
    );
    const config = gymConfig.rows[0] || {};
    if (String(config.messaging_whatsapp_status || '').toUpperCase() !== 'CONNECTED' || !config.messaging_whatsapp_number) {
        return { sent: 0, failed: 0, skipped: 1 };
    }

    const dailyCount = await pool.query(
        `SELECT COUNT(*)::INT AS count
         FROM member_whatsapp_automation_log
         WHERE gym_id = $1 AND local_date = $2::date AND status = 'SENT'`,
        [gym.id, localDate]
    );
    const remainingDaily = Math.max(0, settings.whatsapp_daily_limit - toInt(dailyCount.rows[0]?.count));
    if (remainingDaily <= 0) return { sent: 0, failed: 0, skipped: 1 };

    const templates = await getApprovedWhatsappTemplates(gym.id);
    if (templates.size === 0) return { sent: 0, failed: 0, skipped: 1 };

    const campaigns = [
        { key: 'WHATSAPP_DUE', templateKeys: ['PAYMENT_DUE', 'UNPAID'], criteria: `COALESCE(ld.amount_due, 0) > 0` },
        { key: 'WHATSAPP_RENEWAL', templateKeys: ['RENEWAL_REMINDER', 'EXPIRING_SOON'], criteria: `COALESCE(lm.status, '') = 'ACTIVE' AND (lm.end_date - $2::date) IN (0, 1, 3, 7)` },
        { key: 'WHATSAPP_COMEBACK', templateKeys: ['INACTIVE', 'SALES_OFFER'], criteria: `($2::date - timezone($3, COALESCE(m.last_visit, m.created_at))::date) >= 10` },
        { key: 'WHATSAPP_BIRTHDAY', templateKeys: ['BIRTHDAY', 'SALES_OFFER'], criteria: `m.date_of_birth IS NOT NULL AND TO_CHAR(m.date_of_birth, 'MM-DD') = TO_CHAR($2::date, 'MM-DD')` },
    ];

    const campaign = campaigns.find((item) => pickWhatsappTemplate(templates, item.templateKeys));
    if (!campaign) return { sent: 0, failed: 0, skipped: 1 };
    const selectedTemplate = pickWhatsappTemplate(templates, campaign.templateKeys);
    const recipients = await getWhatsappRecipients({
        gymId: gym.id,
        timezone,
        localDate,
        automationKey: campaign.key,
        criteria: campaign.criteria,
        limit: Math.min(remainingDaily, 25),
    });
    if (recipients.length === 0) return { sent: 0, failed: 0, skipped: 1 };

    const suppressed = await getRecentMetaSuppressionRecipients(gym.id, recipients.map((member) => member.phone), 24);
    let sent = 0;
    let failed = 0;
    for (const member of recipients) {
        const recipientNumber = normalizeLocalIndianPhone(member.phone);
        const suppressedEntry = suppressed.get(`+91${recipientNumber}`) || suppressed.get(recipientNumber);
        if (!recipientNumber || suppressedEntry) {
            failed += 1;
            continue;
        }

        const preview = String(selectedTemplate.whatsapp_text || '').replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_token, key) => {
            const normalized = String(key || '').toLowerCase();
            if (normalized === 'name') return member.full_name || 'Member';
            if (normalized === 'plan') return member.plan_name || 'your plan';
            if (normalized === 'days_left') return String(Math.max(0, toInt(member.days_to_expiry)));
            if (normalized === 'gym_name') return config.name || gym.name || 'GymVault';
            if (normalized === 'message') return 'Your GymVault reminder is ready.';
            return normalized.replace(/_/g, ' ');
        });

        try {
            const delivery = await sendTrackedWhatsAppTemplate({
                gymId: gym.id,
                memberId: member.id,
                initiatedBy: null,
                sourceKind: 'AUTOMATION',
                sourceLabel: campaign.key,
                integratedNumber: config.messaging_whatsapp_number,
                recipientNumber,
                recipientName: member.full_name,
                templateKey: selectedTemplate.template_key,
                templateTitle: selectedTemplate.title,
                templateName: selectedTemplate.whatsapp_template_name,
                templateLanguage: selectedTemplate.whatsapp_template_language || 'en_US',
                messagePreview: preview,
                variables: buildTemplateBodyVariables(selectedTemplate.whatsapp_text, member, config.name || gym.name || 'GymVault'),
            });
            await pool.query(
                `INSERT INTO member_whatsapp_automation_log (gym_id, member_id, local_date, slot_key, automation_key, template_key, status, message, delivery_log_id)
                 VALUES ($1, $2, $3::date, $4, $5, $6, 'SENT', $7, $8)
                 ON CONFLICT (gym_id, member_id, local_date, automation_key) DO NOTHING`,
                [gym.id, member.id, localDate, slot.key, campaign.key, selectedTemplate.template_key, preview, delivery.logId]
            );
            sent += 1;
        } catch (err) {
            failed += 1;
            await pool.query(
                `INSERT INTO member_whatsapp_automation_log (gym_id, member_id, local_date, slot_key, automation_key, template_key, status, message)
                 VALUES ($1, $2, $3::date, $4, $5, $6, 'FAILED', $7)
                 ON CONFLICT (gym_id, member_id, local_date, automation_key) DO NOTHING`,
                [gym.id, member.id, localDate, slot.key, campaign.key, selectedTemplate.template_key, err?.message || 'WhatsApp automation failed']
            ).catch(() => {});
        }
    }

    return { sent, failed, skipped: 0 };
};

const getMemberPushRecipients = async ({ gymId, timezone, localDate, criteria, limit }) => {
    const result = await pool.query(
        `WITH subscribed_members AS (
            SELECT DISTINCT user_id AS member_id
            FROM push_subscriptions
            WHERE gym_id = $1
              AND role = $4
              AND user_id IS NOT NULL
        ),
        latest_membership AS (
            SELECT DISTINCT ON (ms.member_id)
                ms.member_id,
                ms.status,
                ms.end_date
            FROM memberships ms
            WHERE ms.gym_id = $1
              AND ms.deleted_at IS NULL
            ORDER BY ms.member_id, ms.end_date DESC NULLS LAST, ms.created_at DESC
        ),
        latest_due AS (
            SELECT DISTINCT ON (p.user_id)
                p.user_id,
                COALESCE(p.amount_due, 0) AS amount_due
            FROM payments p
            WHERE p.gym_id = $1
              AND p.deleted_at IS NULL
            ORDER BY p.user_id, p.payment_date DESC NULLS LAST, p.id DESC
        )
        SELECT
            m.id,
            m.full_name,
            COALESCE(lm.end_date - $2::date, 0)::INT AS days_to_expiry,
            COALESCE(ld.amount_due, 0)::NUMERIC(10, 2) AS amount_due,
            ($2::date - timezone($3, COALESCE(m.last_visit, m.created_at))::date)::INT AS days_inactive
        FROM members m
        JOIN subscribed_members sm ON sm.member_id = m.id
        LEFT JOIN latest_membership lm ON lm.member_id = m.id
        LEFT JOIN latest_due ld ON ld.user_id = m.id
        WHERE m.gym_id = $1
          AND m.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT 1
              FROM member_notification_automation_log log
              WHERE log.gym_id = $1
                AND log.member_id = m.id
                AND log.local_date = $2::date
          )
          AND ${criteria}
        ORDER BY
          CASE
              WHEN COALESCE(lm.end_date - $2::date, 9999) < 0 THEN 9999
              ELSE COALESCE(lm.end_date - $2::date, 9999)
          END ASC,
          COALESCE(ld.amount_due, 0) DESC,
          ($2::date - timezone($3, COALESCE(m.last_visit, m.created_at))::date) DESC,
          m.full_name ASC
        LIMIT $5`,
        [gymId, localDate, timezone, MEMBER_ROLE, limit]
    );

    return result.rows;
};

const buildMemberRenewalCampaign = async ({ gym, timezone, localDate, limit, settings }) => {
    const recipients = await getMemberPushRecipients({
        gymId: gym.id,
        timezone,
        localDate,
        limit,
        criteria: `lm.status = 'ACTIVE' AND (lm.end_date - $2::date) IN (0, 1, 3, 7, 30)`,
    });

    if (recipients.length === 0) return null;

    return {
        key: 'MEMBER_RENEWAL',
        audience: 'MEMBER',
        slotTitle: 'Member renewal push',
        recipients,
        compose: (member) => {
            const daysLeft = Math.max(0, toInt(member.days_to_expiry));
            const message = buildAutomationMessage({
                settings,
                key: 'MEMBER_RENEWAL',
                variables: {
                    first_name: firstName(member.full_name),
                    gym_name: gym.name,
                    days_left: daysLeft,
                    day_label: pluralize(daysLeft, 'day'),
                },
            });
            return {
                title: message.title,
                body: message.body,
                url: MEMBER_APP_URL,
                icon: '/gymvault-app-icon-192.png',
                badge: '/gymvault-app-icon-64.png',
                tag: `gymvault-member-renewal-${gym.id}`,
            };
        },
    };
};

const buildMemberDueCampaign = async ({ gym, timezone, localDate, limit, settings }) => {
    const recipients = await getMemberPushRecipients({
        gymId: gym.id,
        timezone,
        localDate,
        limit,
        criteria: `COALESCE(ld.amount_due, 0) > 0`,
    });

    if (recipients.length === 0) return null;

    return {
        key: 'MEMBER_DUE',
        audience: 'MEMBER',
        slotTitle: 'Member due reminder',
        recipients,
        compose: (member) => {
            const message = buildAutomationMessage({
                settings,
                key: 'MEMBER_DUE',
                variables: {
                    first_name: firstName(member.full_name),
                    amount_due: formatCurrency(member.amount_due, gym.currency),
                },
            });
            return {
                title: message.title,
                body: message.body,
                url: MEMBER_APP_URL,
                icon: '/gymvault-app-icon-192.png',
                badge: '/gymvault-app-icon-64.png',
                tag: `gymvault-member-due-${gym.id}`,
            };
        },
    };
};

const buildMemberComebackCampaign = async ({ gym, timezone, localDate, limit, settings }) => {
    const recipients = await getMemberPushRecipients({
        gymId: gym.id,
        timezone,
        localDate,
        limit,
        criteria: `($2::date - timezone($3, COALESCE(m.last_visit, m.created_at))::date) >= 7`,
    });

    if (recipients.length === 0) return null;

    return {
        key: 'MEMBER_COMEBACK',
        audience: 'MEMBER',
        slotTitle: 'Member comeback push',
        recipients,
        compose: (member) => {
            const message = buildAutomationMessage({
                settings,
                key: 'MEMBER_COMEBACK',
                variables: {
                    first_name: firstName(member.full_name),
                    days_inactive: toInt(member.days_inactive),
                },
            });
            return {
                title: message.title,
                body: message.body,
                url: MEMBER_APP_URL,
                icon: '/gymvault-app-icon-192.png',
                badge: '/gymvault-app-icon-64.png',
                tag: `gymvault-member-comeback-${gym.id}`,
            };
        },
    };
};

const pickMemberCampaign = async ({ gym, slot, timezone, localDate, settings, remainingDailyLimit }) => {
    if (!slot) return null;
    const limit = Math.min(
        settings.member_max_per_slot || DEFAULT_AUTOMATION_SETTINGS.member_max_per_slot,
        remainingDailyLimit ?? settings.member_daily_limit ?? DEFAULT_AUTOMATION_SETTINGS.member_daily_limit
    );
    if (limit <= 0) return null;

    if (slot.key === 'MORNING') {
        return (
            await buildMemberRenewalCampaign({ gym, timezone, localDate, limit, settings }) ||
            await buildMemberDueCampaign({ gym, timezone, localDate, limit, settings })
        );
    }

    if (slot.key === 'AFTERNOON') {
        return (
            await buildMemberDueCampaign({ gym, timezone, localDate, limit, settings }) ||
            await buildMemberComebackCampaign({ gym, timezone, localDate, limit, settings })
        );
    }

    return (
        await buildMemberComebackCampaign({ gym, timezone, localDate, limit, settings }) ||
        await buildMemberRenewalCampaign({ gym, timezone, localDate, limit, settings })
    );
};

const createMemberCampaignLogs = async ({ gymId, localDate, slotKey, campaign }) => {
    if (!campaign?.recipients?.length) return [];

    const prepared = campaign.recipients.map((member) => ({ member, payload: campaign.compose(member) }));
    const values = [];
    const placeholders = prepared.map(({ member, payload }, index) => {
        const offset = index * 7;
        values.push(gymId, member.id, localDate, slotKey, campaign.key, payload.title, payload.body);
        return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`;
    });

    const inserted = await pool.query(
        `INSERT INTO member_notification_automation_log (gym_id, member_id, local_date, slot_key, automation_key, title, message)
         VALUES ${placeholders.join(', ')}
         ON CONFLICT (gym_id, member_id, local_date) DO NOTHING
         RETURNING id, member_id`,
        values
    );

    return prepared
        .filter(({ member }) => inserted.rows.some((row) => Number(row.member_id) === Number(member.id)))
        .map((entry) => ({
            ...entry,
            logId: inserted.rows.find((row) => Number(row.member_id) === Number(entry.member.id))?.id,
        }));
};

const runAutomatedNotificationNudges = async ({ dryRun = false, forceSlot = null, targetGymId = null } = {}) => {
    if (!dryRun && automationRunPromise) {
        return automationRunPromise;
    }

    const task = (async () => {
        await ensureAutomationSchema();
        const platformAutomationSettings = await getPlatformAutomationSettings();
        const scopedGymId = Number.parseInt(targetGymId, 10) || null;

        const gymsRes = await pool.query(
            `SELECT id, name, COALESCE(NULLIF(currency, ''), 'INR') AS currency, COALESCE(NULLIF(timezone, ''), $1) AS timezone,
                    COALESCE(notification_automation_settings, '{}'::jsonb) AS notification_automation_settings
             FROM gyms
             WHERE ($2::int IS NULL OR id = $2::int)`,
            [DEFAULT_GYM_TIMEZONE, scopedGymId]
        );

        const summary = {
            processed: 0,
            sent: 0,
            internal_campaigns_sent: 0,
            member_campaigns_sent: 0,
            member_pushes_sent: 0,
            whatsapp_messages_sent: 0,
            leakage_findings_created: 0,
            staff_tasks_created: 0,
            skipped: 0,
            candidates: [],
            errors: [],
        };

        for (const gym of gymsRes.rows) {
            summary.processed += 1;

            try {
                const automationSettings = mergeAutomationSettings(platformAutomationSettings, gym.notification_automation_settings);
                if (!automationSettings.automation_enabled) {
                    summary.skipped += 1;
                    continue;
                }

                const timezone = await getGymTimezone(pool, gym.id).catch(() => gym.timezone || DEFAULT_GYM_TIMEZONE);
                const localContext = getLocalTimeContext(timezone);
                const slot = normalizeSlotKey(forceSlot) || getActiveSlot(localContext.localHour);

                if (!slot) {
                    summary.skipped += 1;
                    continue;
                }

                const metrics = await getGymMetrics(gym.id, timezone);
                const leakageFindings = automationSettings.leakage_detector_enabled ? buildRevenueLeakageFindings(metrics, gym) : [];
                let hasCandidate = false;
                let deliveredSomething = false;

                if (leakageFindings.length > 0) {
                    hasCandidate = true;
                    if (dryRun) {
                        summary.candidates.push({
                            audience: 'OWNER_STAFF',
                            gym_id: gym.id,
                            gym_name: gym.name,
                            slot: slot.key,
                            candidate: {
                                key: 'REVENUE_LEAKAGE_FINDINGS',
                                findings: leakageFindings.length,
                                preview: leakageFindings[0],
                            },
                        });
                    } else {
                        const leakageResult = await upsertLeakageFindingsAndTasks({
                            gym,
                            localDate: localContext.localDate,
                            findings: leakageFindings,
                            settings: automationSettings,
                        });
                        summary.leakage_findings_created += leakageResult.findingsCreated;
                        summary.staff_tasks_created += leakageResult.tasksCreated;
                    }
                }

                if (automationSettings.owner_staff_enabled && isSlotEnabled(automationSettings.owner_staff_slots, slot.key)) {
                    const internalSentToday = await getInternalAutomationCountForDay(gym.id, localContext.localDate);
                    if (internalSentToday < (automationSettings.owner_staff_daily_limit || DEFAULT_AUTOMATION_SETTINGS.owner_staff_daily_limit)) {
                        const internalCandidate = pickInternalNotificationCandidate({ slot, metrics, gym, settings: automationSettings, leakageFindings });
                        if (internalCandidate) {
                            hasCandidate = true;
                            if (dryRun) {
                                summary.candidates.push({
                                    audience: 'OWNER_STAFF',
                                    gym_id: gym.id,
                                    gym_name: gym.name,
                                    slot: slot.key,
                                    candidate: internalCandidate,
                                });
                            } else {
                                const notificationRecord = await createNotificationAndLog({
                                    gymId: gym.id,
                                    localDate: localContext.localDate,
                                    slotKey: slot.key,
                                    candidate: internalCandidate,
                                    metrics,
                                });

                                if (!notificationRecord.skipped) {
                                    const pushSent = await sendPushToGym(
                                        gym.id,
                                        {
                                            title: internalCandidate.title,
                                            body: internalCandidate.body,
                                            icon: '/gymvault-app-icon-192.png',
                                            badge: '/gymvault-app-icon-64.png',
                                            url: internalCandidate.url || '/dashboard',
                                            tag: `gymvault-auto-${slot.key.toLowerCase()}-${internalCandidate.key.toLowerCase()}`,
                                        },
                                        PUSH_ROLES
                                    );

                                    await pool.query(
                                        `UPDATE notification_automation_log
                                         SET push_sent_count = $2
                                         WHERE id = $1`,
                                        [notificationRecord.logId, pushSent]
                                    ).catch(() => {});

                                    summary.sent += 1;
                                    summary.internal_campaigns_sent += 1;
                                    deliveredSomething = true;
                                }
                            }
                        }
                    }
                }

                if (automationSettings.whatsapp_autopilot_enabled && isSlotEnabled(automationSettings.member_slots, slot.key)) {
                    hasCandidate = true;
                    if (dryRun) {
                        summary.candidates.push({
                            audience: 'WHATSAPP_MEMBER',
                            gym_id: gym.id,
                            gym_name: gym.name,
                            slot: slot.key,
                            candidate: {
                                key: 'WHATSAPP_AUTOPILOT',
                                daily_limit: automationSettings.whatsapp_daily_limit,
                                quiet_hours: automationSettings.whatsapp_quiet_hours,
                            },
                        });
                    } else {
                        const whatsappResult = await sendWhatsappAutopilot({
                            gym,
                            timezone,
                            localDate: localContext.localDate,
                            slot,
                            settings: automationSettings,
                            localContext,
                        });
                        summary.whatsapp_messages_sent += whatsappResult.sent;
                        if (whatsappResult.sent > 0) {
                            deliveredSomething = true;
                        }
                    }
                }

                if (automationSettings.member_push_enabled && isSlotEnabled(automationSettings.member_slots, slot.key)) {
                    const memberSentToday = await getMemberAutomationCountForDay(gym.id, localContext.localDate);
                    const remainingMemberDailyLimit = Math.max(0, (automationSettings.member_daily_limit || DEFAULT_AUTOMATION_SETTINGS.member_daily_limit) - memberSentToday);

                    if (remainingMemberDailyLimit > 0) {
                        const memberCampaign = await pickMemberCampaign({
                            gym,
                            slot,
                            timezone,
                            localDate: localContext.localDate,
                            settings: automationSettings,
                            remainingDailyLimit: remainingMemberDailyLimit,
                        });

                        if (memberCampaign) {
                            hasCandidate = true;
                            if (dryRun) {
                                summary.candidates.push({
                                    audience: 'MEMBER',
                                    gym_id: gym.id,
                                    gym_name: gym.name,
                                    slot: slot.key,
                                    candidate: {
                                        key: memberCampaign.key,
                                        title: memberCampaign.slotTitle,
                                        recipients: memberCampaign.recipients.length,
                                        preview: memberCampaign.compose(memberCampaign.recipients[0]),
                                    },
                                });
                            } else {
                                const insertedLogs = await createMemberCampaignLogs({
                                    gymId: gym.id,
                                    localDate: localContext.localDate,
                                    slotKey: slot.key,
                                    campaign: memberCampaign,
                                });

                                if (insertedLogs.length > 0) {
                                    const pushResult = await sendPushToUsers(
                                        gym.id,
                                        insertedLogs.map((entry) => entry.member.id),
                                        (userId) => insertedLogs.find((entry) => Number(entry.member.id) === Number(userId))?.payload,
                                        MEMBER_ROLE
                                    );

                                    await Promise.all(insertedLogs.map((entry) => pool.query(
                                        `UPDATE member_notification_automation_log
                                         SET push_sent_count = $2
                                         WHERE id = $1`,
                                        [entry.logId, pushResult.deliveredByUser?.[entry.member.id] || 0]
                                    ))).catch(() => {});

                                    summary.sent += 1;
                                    summary.member_campaigns_sent += 1;
                                    summary.member_pushes_sent += pushResult.delivered;
                                    deliveredSomething = true;
                                }
                            }
                        }
                    }
                }

                if ((dryRun && !hasCandidate) || (!dryRun && !deliveredSomething)) {
                    summary.skipped += 1;
                }
            } catch (err) {
                summary.errors.push({ gym_id: gym.id, message: err.message });
            }
        }

        if (summary.errors.length > 0) {
            console.error('AUTOMATED NOTIFICATION NUDGE ERRORS:', summary.errors);
        }

        return summary;
    })();

    if (dryRun) {
        return task;
    }

    automationRunPromise = task.finally(() => {
        automationRunPromise = null;
    });
    return automationRunPromise;
};

module.exports = {
    DEFAULT_AUTOMATION_SETTINGS,
    ensureAutomationSchema,
    mergeAutomationSettings,
    normalizeAutomationSettings,
    runAutomatedNotificationNudges,
};

const buildOwnerDigest = (metrics, settings) => {
    if (!settings.owner_digest_enabled) return null;
    const totals = {
        renewals: toInt(metrics.expiring_3d_count),
        dues: toInt(metrics.due_members_count),
        leads: toInt(metrics.due_leads_count) + toInt(metrics.trials_today_count),
        low_stock: toInt(metrics.low_stock_count),
        suspicious: toInt(metrics.suspicious_attendance_count),
        payroll: toInt(metrics.pending_payroll_count),
    };
    const workCount = Object.values(totals).reduce((sum, value) => sum + value, 0);
    if (workCount <= 0) return null;

    const message = buildAutomationMessage({ settings, key: 'OWNER_DIGEST', variables: totals });
    return { key: 'OWNER_DIGEST', title: message.title, body: message.body, url: '/dashboard' };
};

const buildRevenueLeakageNudge = (findings, settings) => {
    const count = Array.isArray(findings) ? findings.length : 0;
    if (count <= 0) return null;
    const message = buildAutomationMessage({
        settings,
        key: 'REVENUE_LEAKAGE',
        variables: { count, issue_label: pluralize(count, 'issue') },
    });
    return { key: 'REVENUE_LEAKAGE', title: message.title, body: message.body, url: '/settings?tab=automation' };
};

const minutesFromTime = (value) => {
    const [hours, minutes] = String(value || '00:00').split(':').map((part) => toInt(part));
    return (Math.max(0, Math.min(23, hours)) * 60) + Math.max(0, Math.min(59, minutes));
};

const isWithinQuietHours = (currentTime, quietHours = {}) => {
    const current = minutesFromTime(currentTime);
    const start = minutesFromTime(quietHours.start || DEFAULT_AUTOMATION_SETTINGS.whatsapp_quiet_hours.start);
    const end = minutesFromTime(quietHours.end || DEFAULT_AUTOMATION_SETTINGS.whatsapp_quiet_hours.end);
    if (start === end) return false;
    return start < end ? current >= start && current < end : current >= start || current < end;
};

const buildRevenueLeakageFindings = (metrics, gym) => {
    const findings = [];
    const dueMembers = toInt(metrics.due_members_count);
    const dueAmount = toNumber(metrics.total_due_amount);
    if (dueMembers > 0 && dueAmount > 0) {
        findings.push({
            key: 'PAYMENT_DUES',
            title: 'Pending dues need collection',
            message: `${formatCurrency(dueAmount, gym.currency)} is pending across ${dueMembers} ${pluralize(dueMembers, 'member')}.`,
            severity: dueAmount >= 10000 ? 'HIGH' : 'MEDIUM',
            amount: dueAmount,
            category: 'FOLLOW_UP',
        });
    }
    const suspicious = toInt(metrics.suspicious_attendance_count);
    if (suspicious > 0) {
        findings.push({
            key: 'SUSPICIOUS_ATTENDANCE',
            title: 'Suspicious attendance needs review',
            message: `${suspicious} suspicious ${pluralize(suspicious, 'check-in')} detected today.`,
            severity: 'HIGH',
            amount: 0,
            category: 'FRONT_DESK',
        });
    }
    const lowStock = toInt(metrics.low_stock_count);
    if (lowStock > 0) {
        findings.push({
            key: 'LOW_STOCK',
            title: 'POS stock can block sales',
            message: `${lowStock} POS ${pluralize(lowStock, 'product')} at or below low-stock threshold.`,
            severity: 'MEDIUM',
            amount: 0,
            category: 'INVENTORY',
        });
    }
    const payroll = toInt(metrics.pending_payroll_count);
    if (payroll > 0) {
        findings.push({
            key: 'PAYROLL_PENDING',
            title: 'Payroll approvals are pending',
            message: `${payroll} payroll ${pluralize(payroll, 'entry', 'entries')} waiting for approval.`,
            severity: 'MEDIUM',
            amount: 0,
            category: 'COUNT',
        });
    }
    const renewals = toInt(metrics.expiring_3d_count);
    if (renewals > 0) {
        findings.push({
            key: 'EXPIRING_RENEWALS',
            title: 'Renewals may leak revenue',
            message: `${renewals} active ${pluralize(renewals, 'membership')} expire within 3 days.`,
            severity: 'HIGH',
            amount: 0,
            category: 'FOLLOW_UP',
        });
    }
    return findings;
};