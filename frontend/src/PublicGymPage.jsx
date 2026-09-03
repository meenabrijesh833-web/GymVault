import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CalendarDays, CheckCircle, Dumbbell, MessageSquare, Send, Sparkles, Star, Users } from 'lucide-react';
import PageLoader from './PageLoader';

const asArray = (value) => (Array.isArray(value) ? value : []);
const money = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

const PublicGymPage = ({ slug }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState('');
  const [leadForm, setLeadForm] = useState({ full_name: '', phone: '', email: '', goal: '', trial_date: '' });
  const [frontDesk, setFrontDesk] = useState({ message: '', full_name: '', phone: '' });
  const [frontDeskReply, setFrontDeskReply] = useState('');
  const params = useMemo(() => new URLSearchParams(window.location.search || ''), []);
  const profile = data?.profile || {};
  const plans = asArray(data?.plans);
  const sessions = asArray(data?.sessions);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    axios.get(`/api/public/gyms/${encodeURIComponent(slug)}`)
      .then((response) => { if (!cancelled) setData(response.data || {}); })
      .catch(() => { if (!cancelled) setNotice('This gym page is not available right now.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug]);

  const submitLead = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setNotice('');
    try {
      const response = await axios.post(`/api/public/gyms/${encodeURIComponent(slug)}/leads`, {
        ...leadForm,
        source: 'Public Page',
        source_detail: document.referrer || window.location.hostname,
        utm_source: params.get('utm_source') || 'public_page',
        utm_medium: params.get('utm_medium') || 'web',
        utm_campaign: params.get('utm_campaign') || '',
        referral_code: params.get('ref') || '',
      });
      setNotice(response.data?.message || 'Your enquiry has been received.');
      setLeadForm({ full_name: '', phone: '', email: '', goal: '', trial_date: '' });
    } catch (err) {
      setNotice(err?.response?.data?.error || 'Unable to submit right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const askFrontDesk = async (event) => {
    event.preventDefault();
    setAsking(true);
    setFrontDeskReply('');
    try {
      const response = await axios.post(`/api/public/gyms/${encodeURIComponent(slug)}/front-desk`, {
        ...frontDesk,
        source: 'AI Front Desk',
        utm_source: params.get('utm_source') || 'front_desk',
        utm_medium: params.get('utm_medium') || 'chat',
        utm_campaign: params.get('utm_campaign') || '',
      });
      setFrontDeskReply(response.data?.reply || 'The gym team will help you shortly.');
    } catch (err) {
      setFrontDeskReply(err?.response?.data?.error || 'Front desk is unavailable right now.');
    } finally {
      setAsking(false);
    }
  };

  if (loading) return <div className="min-h-screen bg-[#f6f1e8] p-4"><PageLoader className="min-h-[80vh]" label="Loading gym page" /></div>;

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f1e8] p-6 text-center">
        <div className="max-w-md rounded-[28px] bg-white p-8 shadow-xl">
          <Dumbbell className="mx-auto text-slate-900" size={32} />
          <h1 className="mt-4 text-2xl font-black text-slate-900">Gym page unavailable</h1>
          <p className="mt-2 text-sm font-semibold text-slate-500">{notice || 'Please check the link and try again.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f1e8] text-slate-950">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex items-center justify-between gap-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-950 text-white shadow-lg"><Dumbbell size={20} /></div>
            <div><p className="text-lg font-black leading-none">{profile.name || 'GymVault Gym'}</p><p className="mt-1 text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{profile.city || profile.address || 'Fitness Club'}</p></div>
          </div>
          {profile.support_whatsapp && <a href={`https://wa.me/${String(profile.support_whatsapp).replace(/\D/g, '')}`} className="hidden rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white shadow-lg transition hover:bg-emerald-700 sm:inline-flex">WhatsApp</a>}
        </header>

        <main className="grid gap-6 py-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,.55fr)] lg:items-start">
          <section className="overflow-hidden rounded-[36px] bg-slate-950 text-white shadow-[0_30px_80px_-45px_rgba(15,23,42,0.8)]">
            <div className="relative p-7 sm:p-10 lg:min-h-[540px]">
              <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 12% 18%, rgba(34,197,94,.24), transparent 30%), radial-gradient(circle at 82% 18%, rgba(249,115,22,.22), transparent 33%), linear-gradient(145deg,#111827,#0f172a 58%,#1f2937)' }} />
              <div className="relative max-w-3xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.18em] text-white/75"><Sparkles size={14} /> Trial Open</div>
                <h1 className="mt-6 text-4xl font-black leading-[0.95] tracking-tight sm:text-6xl">{profile.headline || `Train at ${profile.name}`}</h1>
                <p className="mt-5 max-w-2xl text-base font-semibold leading-7 text-white/68">{profile.description || 'Book a trial, compare plans, and talk to the gym team directly.'}</p>
                {profile.offer_text && <p className="mt-5 inline-flex rounded-2xl bg-white px-4 py-3 text-sm font-black text-slate-950">{profile.offer_text}</p>}
              </div>
              <div className="relative mt-10 grid gap-3 sm:grid-cols-3">
                <div className="rounded-3xl border border-white/10 bg-white/10 p-4 backdrop-blur"><Users size={20} className="text-emerald-300" /><p className="mt-3 text-2xl font-black">{plans.length || 0}</p><p className="text-xs font-bold text-white/55">Plans</p></div>
                <div className="rounded-3xl border border-white/10 bg-white/10 p-4 backdrop-blur"><CalendarDays size={20} className="text-orange-300" /><p className="mt-3 text-2xl font-black">{sessions.length || 0}</p><p className="text-xs font-bold text-white/55">Upcoming classes</p></div>
                <div className="rounded-3xl border border-white/10 bg-white/10 p-4 backdrop-blur"><Star size={20} className="text-amber-300" /><p className="mt-3 text-2xl font-black">Trial</p><p className="text-xs font-bold text-white/55">Fast follow-up</p></div>
              </div>
            </div>
          </section>

          <aside className="rounded-[30px] bg-white p-5 shadow-[0_22px_60px_-35px_rgba(15,23,42,0.45)]">
            <h2 className="text-2xl font-black text-slate-900">{profile.trial_cta || 'Book a Trial'}</h2>
            <p className="mt-1 text-sm font-semibold text-slate-500">Share your details and the gym team will confirm the best slot.</p>
            <form onSubmit={submitLead} className="mt-5 space-y-3">
              <input required value={leadForm.full_name} onChange={(event) => setLeadForm((prev) => ({ ...prev, full_name: event.target.value }))} placeholder="Full name" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100" />
              <input required value={leadForm.phone} onChange={(event) => setLeadForm((prev) => ({ ...prev, phone: event.target.value }))} placeholder="Phone number" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100" />
              <input value={leadForm.email} onChange={(event) => setLeadForm((prev) => ({ ...prev, email: event.target.value }))} placeholder="Email optional" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100" />
              <input value={leadForm.goal} onChange={(event) => setLeadForm((prev) => ({ ...prev, goal: event.target.value }))} placeholder="Fitness goal" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100" />
              <input type="datetime-local" value={leadForm.trial_date} onChange={(event) => setLeadForm((prev) => ({ ...prev, trial_date: event.target.value }))} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100" />
              <button disabled={submitting} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-700 disabled:opacity-60"><Send size={16} /> {submitting ? 'Sending...' : 'Send Enquiry'}</button>
            </form>
            {notice && <p className="mt-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">{notice}</p>}
          </aside>
        </main>

        <section className="grid gap-5 py-4 lg:grid-cols-2">
          <div className="rounded-[30px] bg-white p-5 shadow-[0_22px_60px_-35px_rgba(15,23,42,0.35)]">
            <h2 className="text-2xl font-black text-slate-900">Plans</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {plans.map((plan) => <div key={plan.id} className="rounded-3xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><p className="text-base font-black text-slate-900">{plan.name}</p>{plan.is_popular && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black uppercase text-amber-700">Popular</span>}</div><p className="mt-3 text-3xl font-black text-slate-950">Rs {money(plan.price)}</p><p className="mt-1 text-xs font-bold text-slate-500">{plan.duration_months || Math.round((plan.duration_days || 30) / 30)} month plan</p>{plan.description && <p className="mt-3 text-sm font-semibold text-slate-600">{plan.description}</p>}</div>)}
              {plans.length === 0 && <p className="rounded-2xl bg-slate-50 p-5 text-sm font-bold text-slate-500">Plans will appear here once the gym publishes them.</p>}
            </div>
          </div>

          <div className="rounded-[30px] bg-white p-5 shadow-[0_22px_60px_-35px_rgba(15,23,42,0.35)]">
            <h2 className="text-2xl font-black text-slate-900">AI Front Desk</h2>
            <p className="mt-1 text-sm font-semibold text-slate-500">Ask about plans, class timings, trial visits, or fees.</p>
            <form onSubmit={askFrontDesk} className="mt-4 space-y-3">
              <textarea required value={frontDesk.message} onChange={(event) => setFrontDesk((prev) => ({ ...prev, message: event.target.value }))} rows={3} placeholder="What is the monthly fee and can I book a trial tomorrow?" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-100" />
              <div className="grid gap-3 sm:grid-cols-2"><input value={frontDesk.full_name} onChange={(event) => setFrontDesk((prev) => ({ ...prev, full_name: event.target.value }))} placeholder="Name optional" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-100" /><input value={frontDesk.phone} onChange={(event) => setFrontDesk((prev) => ({ ...prev, phone: event.target.value }))} placeholder="Phone optional" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-100" /></div>
              <button disabled={asking} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 px-4 py-3 text-sm font-black text-white transition hover:bg-slate-800 disabled:opacity-60"><MessageSquare size={16} /> {asking ? 'Thinking...' : 'Ask Front Desk'}</button>
            </form>
            {frontDeskReply && <p className="mt-4 rounded-2xl bg-slate-100 px-4 py-3 text-sm font-bold leading-6 text-slate-700">{frontDeskReply}</p>}
          </div>
        </section>

        {sessions.length > 0 && <section className="py-5"><h2 className="text-2xl font-black text-slate-900">Upcoming Classes</h2><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{sessions.slice(0, 9).map((session) => <div key={session.id} className="rounded-3xl bg-white p-4 shadow-[0_18px_45px_-35px_rgba(15,23,42,0.4)]"><div className="flex items-center justify-between gap-3"><p className="font-black text-slate-900">{session.title}</p><CheckCircle size={17} className={session.seats_left > 0 ? 'text-emerald-500' : 'text-amber-500'} /></div><p className="mt-2 text-sm font-bold text-slate-500">{new Date(session.starts_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p><p className="mt-1 text-xs font-semibold text-slate-400">{session.trainer_name || 'Coach'} - {session.seats_left ?? 'Open'} seats left</p></div>)}</div></section>}
      </div>
    </div>
  );
};

export default PublicGymPage;