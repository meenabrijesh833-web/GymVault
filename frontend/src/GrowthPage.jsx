import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AlertTriangle, CheckCircle, Copy, CreditCard, ExternalLink, Inbox, Link,
  Megaphone, MessageSquare, RefreshCw, Search, Send, Share2, Sparkles, Star,
} from 'lucide-react';
import PageLoader from './PageLoader';

const DEFAULT_FORM = {
  public_slug: '',
  public_profile: { headline: '', description: '', trial_cta: 'Book a Trial', offer_text: '' },
  local_seo_profile: { seo_title: '', seo_description: '', google_business_url: '', primary_area: '', offer_keywords: '' },
  referral_settings: { enabled: true, reward_text: 'Bring a friend and unlock a gym reward.', reward_value: 0, terms: '' },
  review_settings: { enabled: true, google_review_url: '', minimum_checkins: 3, private_feedback_text: 'Tell us what we can improve before we ask for a public review.' },
  recurring_billing_settings: { enabled: false, provider: 'Razorpay', retry_days: '1,3,5', member_update_link_text: 'Update payment method', lock_access_after_days: 7 },
};

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const asArray = (value) => (Array.isArray(value) ? value : []);
const money = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const mergeForm = (gym = {}) => ({
  ...DEFAULT_FORM,
  public_slug: gym.public_slug || '',
  public_profile: { ...DEFAULT_FORM.public_profile, ...asObject(gym.public_profile) },
  local_seo_profile: { ...DEFAULT_FORM.local_seo_profile, ...asObject(gym.local_seo_profile) },
  referral_settings: { ...DEFAULT_FORM.referral_settings, ...asObject(gym.referral_settings) },
  review_settings: { ...DEFAULT_FORM.review_settings, ...asObject(gym.review_settings) },
  recurring_billing_settings: { ...DEFAULT_FORM.recurring_billing_settings, ...asObject(gym.recurring_billing_settings) },
});

const Field = ({ label, value, onChange, placeholder = '', textarea = false }) => (
  <label className="block">
    <span className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-400">{label}</span>
    {textarea ? (
      <textarea value={value || ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} rows={3} className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
    ) : (
      <input value={value || ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
    )}
  </label>
);

const ToggleRow = ({ label, description, checked, onChange }) => (
  <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-indigo-200 hover:bg-indigo-50/40">
    <span>
      <span className="block text-sm font-black text-slate-800">{label}</span>
      <span className="mt-0.5 block text-xs font-semibold text-slate-500">{description}</span>
    </span>
    <span className={`h-7 w-12 rounded-full p-1 transition ${checked ? 'bg-emerald-500' : 'bg-slate-300'}`}>
      <span className={`block h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : ''}`} />
    </span>
  </button>
);

const MetricCard = ({ icon: CardIcon, label, value, hint, accent = 'indigo' }) => {
  const color = { indigo: 'bg-indigo-50 text-indigo-600', emerald: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600', rose: 'bg-rose-50 text-rose-600' }[accent];
  return (
    <div className="rounded-[24px] border border-white/70 bg-white/85 p-5 shadow-[0_18px_45px_-34px_rgba(15,23,42,0.35)] backdrop-blur-sm">
      <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-2xl ${color}`}>{React.createElement(CardIcon, { size: 20 })}</div>
      <p className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-black text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-xs font-semibold text-slate-500">{hint}</p>}
    </div>
  );
};

const GrowthPage = ({ appRuntime }) => {
  const { token, toast, navigateTo } = appRuntime;
  const [data, setData] = useState(null);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningDunning, setRunningDunning] = useState(false);
  const [requestingReviews, setRequestingReviews] = useState(false);
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const headers = useMemo(() => ({ 'x-auth-token': token }), [token]);

  const loadGrowth = useCallback(async ({ soft = false } = {}) => {
    if (!token) return;
    if (soft) setRefreshing(true); else setLoading(true);
    try {
      const response = await axios.get('/api/growth/overview', { headers });
      setData(response.data || {});
      setForm(mergeForm(response.data?.gym || {}));
    } catch (err) {
      toast?.(err?.response?.data?.error || 'Unable to load Growth OS.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [headers, toast, token]);

  useEffect(() => { loadGrowth(); }, [loadGrowth]);

  const updateForm = (section, key, value) => setForm((prev) => ({ ...prev, [section]: { ...prev[section], [key]: value } }));

  const saveSettings = async () => {
    setSaving(true);
    try {
      await axios.put('/api/growth/settings', form, { headers });
      toast?.('Growth settings saved.', 'success');
      await loadGrowth({ soft: true });
    } catch (err) {
      toast?.(err?.response?.data?.error || 'Unable to save Growth settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value || '');
      toast?.(`${label} copied.`, 'success');
    } catch (_err) {
      toast?.('Copy failed. Select and copy manually.', 'warning');
    }
  };

  const runDunning = async () => {
    setRunningDunning(true);
    try {
      const response = await axios.post('/api/growth/dunning/run', { channel: 'WHATSAPP' }, { headers });
      toast?.(response.data?.message || 'Payment recovery queued.', 'success');
      await loadGrowth({ soft: true });
    } catch (err) {
      toast?.(err?.response?.data?.error || 'Unable to queue payment recovery.', 'error');
    } finally {
      setRunningDunning(false);
    }
  };

  const requestReviews = async () => {
    const memberIds = asArray(data?.reviews?.candidates).slice(0, 10).map((member) => member.id);
    if (memberIds.length === 0) return toast?.('No review-ready members right now.', 'warning');
    setRequestingReviews(true);
    try {
      const response = await axios.post('/api/growth/reviews/request', { member_ids: memberIds, channel: 'WHATSAPP' }, { headers });
      toast?.(response.data?.message || 'Review requests queued.', 'success');
      await loadGrowth({ soft: true });
    } catch (err) {
      toast?.(err?.response?.data?.error || 'Unable to queue review requests.', 'error');
    } finally {
      setRequestingReviews(false);
    }
  };

  const generateReferralCodes = async () => {
    setGeneratingCodes(true);
    try {
      const response = await axios.post('/api/growth/referrals/backfill-codes', {}, { headers });
      toast?.(`${asArray(response.data?.members).length} referral codes generated.`, 'success');
      await loadGrowth({ soft: true });
    } catch (err) {
      toast?.(err?.response?.data?.error || 'Unable to generate referral codes.', 'error');
    } finally {
      setGeneratingCodes(false);
    }
  };

  const attribution = asArray(data?.lead_attribution);
  const dunningCandidates = asArray(data?.dunning?.candidates);
  const reviewCandidates = asArray(data?.reviews?.candidates);
  const inboxThreads = asArray(data?.inbox?.threads);
  const publicUrl = data?.links?.public_url || '';
  const widgetSnippet = data?.links?.widget_snippet || '';

  if (loading) return <PageLoader className="min-h-[56vh]" label="Loading Growth OS" />;

  return (
    <div className="space-y-6 pb-24">
      <div className="overflow-hidden rounded-[30px] border border-white/70 bg-slate-950 text-white shadow-[0_28px_70px_-42px_rgba(15,23,42,0.8)]">
        <div className="relative p-6 sm:p-8">
          <div className="absolute inset-0 opacity-80" style={{ background: 'radial-gradient(circle at 15% 20%, rgba(34,197,94,.22), transparent 34%), radial-gradient(circle at 86% 18%, rgba(249,115,22,.18), transparent 36%), linear-gradient(135deg,#0f172a,#111827)' }} />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.18em] text-white/70"><Sparkles size={14} /> Growth OS</div>
              <h1 className="mt-4 max-w-3xl text-3xl font-black tracking-tight sm:text-5xl">Lead capture, recovery, reviews, referrals, and inbox in one owner workflow.</h1>
              <p className="mt-3 max-w-2xl text-sm font-semibold leading-6 text-white/62">Public trial funnel, AI front desk, attribution, payment recovery, reputation, referrals, local SEO, widgets, and unified inbox.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => loadGrowth({ soft: true })} disabled={refreshing} className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-black text-white transition hover:bg-white/15 disabled:opacity-60"><RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} /> Refresh</button>
              <button onClick={() => copyText(publicUrl, 'Public page link')} className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-emerald-50"><Copy size={16} /> Copy Page</button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Megaphone} label="30-day leads" value={attribution.reduce((sum, item) => sum + Number(item.leads || 0), 0)} hint="Tracked by source/campaign" />
        <MetricCard icon={CreditCard} label="Recovery queue" value={`Rs ${money(data?.dunning?.total_due)}`} hint={`${dunningCandidates.length} unpaid records`} accent="rose" />
        <MetricCard icon={Star} label="Review-ready" value={reviewCandidates.length} hint="Happy active members" accent="amber" />
        <MetricCard icon={Inbox} label="Inbox threads" value={inboxThreads.length} hint="Leads, dues, messages" accent="emerald" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)]">
        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div><h2 className="text-xl font-black text-slate-900">Public Sales Funnel</h2><p className="mt-1 text-sm font-semibold text-slate-500">Share this page from ads, QR posters, Instagram bio, and Google Business.</p></div>
            {publicUrl && <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-black text-white transition hover:bg-slate-800">Open <ExternalLink size={15} /></a>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Public slug" value={form.public_slug} onChange={(value) => setForm((prev) => ({ ...prev, public_slug: value }))} placeholder="your-gym-name" />
            <Field label="CTA text" value={form.public_profile.trial_cta} onChange={(value) => updateForm('public_profile', 'trial_cta', value)} placeholder="Book a Trial" />
            <Field label="Headline" value={form.public_profile.headline} onChange={(value) => updateForm('public_profile', 'headline', value)} placeholder="Train stronger in Jaipur" />
            <Field label="Offer" value={form.public_profile.offer_text} onChange={(value) => updateForm('public_profile', 'offer_text', value)} placeholder="7-day trial open this week" />
            <div className="sm:col-span-2"><Field label="Description" textarea value={form.public_profile.description} onChange={(value) => updateForm('public_profile', 'description', value)} placeholder="Describe your gym, trial, audience, and best promise." /></div>
          </div>
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-black text-slate-800">Website widget</p><p className="text-xs font-semibold text-slate-500">Paste this into any website to capture trial leads.</p></div><button onClick={() => copyText(widgetSnippet, 'Widget snippet')} className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-700 shadow-sm hover:text-indigo-600"><Copy size={14} /> Copy</button></div>
            <code className="mt-3 block overflow-x-auto whitespace-nowrap rounded-xl bg-slate-950 px-4 py-3 text-xs font-semibold text-emerald-200">{widgetSnippet || 'Save settings to generate widget snippet.'}</code>
          </div>
        </section>

        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm">
          <h2 className="text-xl font-black text-slate-900">Local SEO & Reputation</h2>
          <p className="mt-1 text-sm font-semibold text-slate-500">Google profile, reviews, referrals, and public search copy.</p>
          <div className="mt-5 space-y-4">
            <Field label="SEO title" value={form.local_seo_profile.seo_title} onChange={(value) => updateForm('local_seo_profile', 'seo_title', value)} placeholder="Best Gym in Mansarovar" />
            <Field label="Primary area" value={form.local_seo_profile.primary_area} onChange={(value) => updateForm('local_seo_profile', 'primary_area', value)} placeholder="Mansarovar, Jaipur" />
            <Field label="Google review URL" value={form.review_settings.google_review_url} onChange={(value) => updateForm('review_settings', 'google_review_url', value)} placeholder="https://g.page/r/.../review" />
            <Field label="Referral reward" value={form.referral_settings.reward_text} onChange={(value) => updateForm('referral_settings', 'reward_text', value)} placeholder="Refer a friend and get 7 bonus days" />
            <ToggleRow label="Review engine" description="Queue requests for happy, recently active members." checked={Boolean(form.review_settings.enabled)} onChange={(value) => updateForm('review_settings', 'enabled', value)} />
            <ToggleRow label="Referral engine" description="Generate referral links and track referred leads." checked={Boolean(form.referral_settings.enabled)} onChange={(value) => updateForm('referral_settings', 'enabled', value)} />
          </div>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm xl:col-span-2">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-black text-slate-900">Unified Inbox</h2><p className="mt-1 text-sm font-semibold text-slate-500">Leads, payment recovery, inactive members, and WhatsApp activity.</p></div><button onClick={() => navigateTo?.('Leads')} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-700 transition hover:border-indigo-200 hover:text-indigo-600"><MessageSquare size={16} /> Open Leads</button></div>
          <div className="space-y-3">
            {inboxThreads.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm font-bold text-slate-500">No active inbox items right now.</div> : inboxThreads.slice(0, 12).map((thread) => (
              <div key={`${thread.kind}-${thread.id}`} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">{thread.kind}</span><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-indigo-600">{thread.status || 'OPEN'}</span></div><p className="mt-2 text-sm font-black text-slate-900">{thread.full_name || 'Unknown contact'}</p><p className="mt-1 text-xs font-semibold text-slate-500">{thread.phone || thread.email || 'No contact'} - {thread.source || 'GymVault'}</p><p className="mt-2 line-clamp-2 text-sm font-semibold text-slate-600">{thread.preview || thread.source_detail || 'Follow up from Growth OS.'}</p></div><span className="shrink-0 text-xs font-bold text-slate-400">{thread.last_activity_at ? new Date(thread.last_activity_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : 'New'}</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm">
          <h2 className="text-xl font-black text-slate-900">Autopay & Recovery</h2>
          <p className="mt-1 text-sm font-semibold text-slate-500">Prepare recurring payment collection and queue failed/due recovery.</p>
          <div className="mt-5 space-y-4"><ToggleRow label="Recurring billing" description="Powers due recovery rules and readiness." checked={Boolean(form.recurring_billing_settings.enabled)} onChange={(value) => updateForm('recurring_billing_settings', 'enabled', value)} /><Field label="Retry days" value={form.recurring_billing_settings.retry_days} onChange={(value) => updateForm('recurring_billing_settings', 'retry_days', value)} placeholder="1,3,5" /><Field label="Access lock after days" value={String(form.recurring_billing_settings.lock_access_after_days || '')} onChange={(value) => updateForm('recurring_billing_settings', 'lock_access_after_days', value)} placeholder="7" /><div className="rounded-2xl border border-rose-100 bg-rose-50 p-4"><p className="text-sm font-black text-rose-700">Rs {money(data?.dunning?.total_due)} pending</p><p className="mt-1 text-xs font-semibold text-rose-600/80">{dunningCandidates.length} members are ready for recovery follow-up.</p></div><button onClick={runDunning} disabled={runningDunning || dunningCandidates.length === 0} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 py-3 text-sm font-black text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"><Send size={16} /> {runningDunning ? 'Queueing...' : 'Queue Recovery Run'}</button></div>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm"><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black text-slate-900">Review Engine</h2><p className="mt-1 text-sm font-semibold text-slate-500">Ask happy members at the right time.</p></div><Star size={22} className="text-amber-500" /></div><div className="mt-4 space-y-3">{reviewCandidates.slice(0, 5).map((member) => <div key={member.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3"><div className="min-w-0"><p className="truncate text-sm font-black text-slate-800">{member.full_name}</p><p className="text-xs font-semibold text-slate-500">{member.checkins_30d} check-ins in 30 days</p></div><CheckCircle size={17} className="text-emerald-500" /></div>)}{reviewCandidates.length === 0 && <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm font-bold text-slate-500">No review-ready members yet.</p>}</div><button onClick={requestReviews} disabled={requestingReviews || reviewCandidates.length === 0} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-3 text-sm font-black text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"><Star size={16} /> {requestingReviews ? 'Queueing...' : 'Request Reviews'}</button></section>
        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm"><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black text-slate-900">Referral Engine</h2><p className="mt-1 text-sm font-semibold text-slate-500">Track referred leads and reward members.</p></div><Share2 size={22} className="text-emerald-600" /></div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-2xl bg-emerald-50 p-4"><p className="text-2xl font-black text-emerald-700">{data?.referrals?.summary?.total || 0}</p><p className="text-xs font-bold text-emerald-700/70">Total referrals</p></div><div className="rounded-2xl bg-slate-100 p-4"><p className="text-2xl font-black text-slate-800">{data?.referrals?.summary?.pending || 0}</p><p className="text-xs font-bold text-slate-500">Pending rewards</p></div></div><button onClick={generateReferralCodes} disabled={generatingCodes} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-700 disabled:opacity-50"><Link size={16} /> {generatingCodes ? 'Generating...' : 'Generate Member Codes'}</button></section>
        <section className="rounded-[28px] border border-white/70 bg-white/88 p-5 shadow-[0_20px_55px_-38px_rgba(15,23,42,0.45)] backdrop-blur-sm"><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black text-slate-900">Source ROI</h2><p className="mt-1 text-sm font-semibold text-slate-500">Know what brings trials and sales.</p></div><Search size={22} className="text-indigo-600" /></div><div className="mt-4 space-y-3">{attribution.slice(0, 6).map((item) => <div key={`${item.source}-${item.campaign}`} className="rounded-2xl border border-slate-200 bg-white p-3"><div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-black text-slate-800">{item.source}</p><span className="text-sm font-black text-indigo-600">{item.leads}</span></div><p className="mt-1 text-xs font-semibold text-slate-500">{item.campaign} - {item.trials} trials - {item.wins} wins</p></div>)}{attribution.length === 0 && <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm font-bold text-slate-500">Lead source data appears once public forms receive enquiries.</p>}</div></section>
      </div>

      <div className="sticky bottom-20 z-20 flex justify-end sm:bottom-6"><button onClick={saveSettings} disabled={saving} className="inline-flex items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-black text-white shadow-2xl transition hover:bg-slate-800 disabled:opacity-60">{saving ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle size={16} />} {saving ? 'Saving...' : 'Save Growth OS'}</button></div>
      {dunningCandidates.length > 0 && <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800"><AlertTriangle size={16} className="mr-2 inline" /> Payment recovery queues reminders/tasks; live WhatsApp sending still depends on approved templates and MSG91 setup.</div>}
    </div>
  );
};

export default GrowthPage;