
declare global {
  interface Window {
    PasswordCredential: typeof PasswordCredential;
  }
  interface PasswordCredentialData {
    id: string;
    password: string;
    name?: string;
    iconURL?: string;
  }
  class PasswordCredential extends Credential {
    constructor(data: PasswordCredentialData);
    readonly password: string;
  }
}

import React, { useState, useEffect } from 'react';
import { Mail, Lock, ArrowRight, AlertCircle, RefreshCw, Eye, EyeOff, Download, X, Share, MoreVertical, RotateCcw, Building2, Send, Home, CheckCircle2, Sun, Moon } from 'lucide-react';
import { hrService } from '../services/hrService';
import { authService } from '../services/auth.service';
import { isSupabaseConfigured } from '../services/supabase';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';

interface LoginProps {
  onLoginSuccess: (user: any) => void;
  onRegisterClick?: () => void;
  onBackToLanding?: () => void;
  initError?: string;
  companyName?: string;
}

const BrandLogo: React.FC<{ companyName?: string; subtitle?: string }> = ({
  companyName = 'EcoGlobal Trading BD',
  subtitle = 'Sign in to Company OS',
}) => (
  <div className="flex flex-col items-center text-center gap-3.5">
    <div className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 shadow-[0_1px_2px_rgba(15,23,42,0.06)] flex items-center justify-center p-1.5">
      <img src="/img/logo.png" alt={companyName} className="w-full h-full object-contain" />
    </div>
    <div className="space-y-1">
      <h1
        className="text-[22px] font-semibold tracking-[-0.025em] text-slate-900 dark:text-slate-50 leading-tight"
        style={{ fontFamily: 'var(--dl-font-display)' }}
      >
        {companyName}
      </h1>
      <p className="text-[13px] font-normal text-slate-500 dark:text-slate-400">
        {subtitle}
      </p>
    </div>
  </div>
);

const Login: React.FC<LoginProps> = ({ onLoginSuccess, onRegisterClick, onBackToLanding, initError, companyName = 'EcoGlobal Trading BD' }) => {
  const { showToast } = useToast();
  const { darkMode, setDarkModePreference } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initError || '');
  const [isLoading, setIsLoading] = useState(false);
  const [showResend, setShowResend] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState<'idle' | 'loading' | 'sent' | 'error'>('idle');
  const [forgotError, setForgotError] = useState('');

  // Install Help State
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  
  const isConfigured = isSupabaseConfigured();

  useEffect(() => {
    if (!showInstallHelp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowInstallHelp(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showInstallHelp]);

  useEffect(() => {
    // 1. Detect platform
    // iOS: only Safari-based browsers on Apple devices
    // Mobile: Android, HarmonyOS (Honor/Huawei), or any other mobile device
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const mobile = /Android|HarmonyOS|webOS|BlackBerry|Opera Mini|IEMobile|Mobile/i.test(ua) || ios;
    setIsIOS(ios);
    setIsMobile(mobile);

    // 2. Check if already installed as PWA (standalone mode)
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as any).standalone === true;
    setIsInstalled(isStandalone);

    // 3. Check Native Prompt Status (Immediate)
    if ((window as any).deferredPWAPrompt) {
      setCanPrompt(true);
    }

    // 4. Listen for Native Prompt Event (Async)
    const handlePwaReady = () => setCanPrompt(true);
    window.addEventListener('pwa-install-available', handlePwaReady);

    return () => window.removeEventListener('pwa-install-available', handlePwaReady);
  }, []);

  const handleInstallClick = async () => {
    // 1. Try Native Prompt First (Android/Desktop Chrome)
    const promptEvent = (window as any).deferredPWAPrompt;

    if (promptEvent) {
      promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      console.log(`User response to install prompt: ${outcome}`);

      if (outcome === 'accepted') {
        (window as any).deferredPWAPrompt = null;
        setCanPrompt(false);
      }
    } else {
      // 2. Fallback: Show instructions
      // On iOS: show Safari share instructions
      // On Android (non-Chrome browsers like Honor): show browser menu instructions
      setShowInstallHelp(true);
    }
  };

  // Full "nuclear" reset — destroys every client-side trace of the app so a
  // post-migration stale cache (Workbox precache, Supabase auth IndexedDB,
  // stale subscription ref, etc.) cannot survive into the next session.
  // Steps run in best-effort order; any individual failure must not block the
  // final reload.
  const handleSystemReset = async () => {
    if (!confirm("Reset App Cache? This will sign you out and reload the app.")) return;
    try {
      // 1. Wipe Workbox / runtime caches (the SW unregister below does NOT
      //    clear these — they live independently in CacheStorage).
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k).catch(() => false)));
      }
      // 2. Unregister every service worker.
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister().catch(() => false)));
      }
      // 3. Drop every IndexedDB database (Supabase auth lives here on some
      //    browsers; clearing it ensures a fully fresh session).
      if ('indexedDB' in window && (indexedDB as any).databases) {
        try {
          const dbs: { name?: string }[] = await (indexedDB as any).databases();
          await Promise.all(
            dbs.map(db =>
              db.name
                ? new Promise<void>((res) => {
                    const req = indexedDB.deleteDatabase(db.name!);
                    req.onsuccess = req.onerror = req.onblocked = () => res();
                  })
                : Promise.resolve()
            )
          );
        } catch { /* indexedDB.databases() not supported on Safari < 14 */ }
      }
      // 4. Wipe web storage.
      try { localStorage.clear(); } catch { /* private mode */ }
      try { sessionStorage.clear(); } catch { /* private mode */ }
    } finally {
      // 5. Hard reload with a cache-bust query so the HTML shell itself is
      //    re-requested from the network.
      window.location.replace(window.location.pathname + '?_=' + Date.now());
    }
  };

  // Non-destructive sibling of the Reset button: ask the active service
  // worker to check for a new build. If one is waiting, vite-plugin-pwa's
  // controllerchange handler will reload the page automatically; otherwise
  // the user gets a toast that they are already current.
  const handleCheckForUpdates = async () => {
    if (!('serviceWorker' in navigator)) {
      showToast('Service workers not supported in this browser.', 'error');
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        showToast('App is not installed as a PWA.', 'info');
        return;
      }
      await reg.update();
      if (reg.waiting) {
        showToast('Update found — reloading…', 'success');
        // Ask the waiting SW to take over; controllerchange triggers reload.
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      } else {
        showToast('You are on the latest version.', 'success');
      }
    } catch (err: any) {
      console.error('[Login] Update check failed:', err);
      showToast('Could not check for updates.', 'error');
    }
  };

  const handleResendVerification = async () => {
    if (!email) return;
    try {
      const result = await hrService.requestVerificationEmail(email);
      showToast(result.message || "A new verification link has been sent to your email.", result.success ? "success" : "info");
      if (result.success && result.message.includes('already verified')) {
        // Account is already confirmed — clear the error so user can retry login
        setError("");
      }
      setShowResend(false);
    } catch (e) {
      showToast("Failed to send verification email.", "error");
    }
  };

  // Trigger iOS Safari / WKWebView "Save Password" via hidden form submission.
  //
  // Why this works:
  //   Safari only triggers the password save dialog on a real form navigation,
  //   not on XHR/fetch-only logins. We create a hidden form targeting a hidden
  //   iframe and submit it. The iframe absorbs the resulting 404.
  //
  // iOS PWA (standalone) specifics:
  //   WKWebView requires the form to be rendered (painted) for at least one
  //   animation frame before submission, otherwise credential detection is skipped.
  //   We also set the iframe src to about:blank first so WKWebView treats it as
  //   a valid navigation target (empty iframes can be ignored in standalone mode).
  //
  // IMPORTANT: This must be called BEFORE onLoginSuccess triggers a route change,
  //   otherwise the login form's DOM context is lost and Safari won't associate
  //   the credentials with this page. We wrap onLoginSuccess in the rAF callback
  //   so the form is submitted first, then login completes.
  const triggerSafariPasswordSave = (onComplete: () => void) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.name = 'safari-password-save';
      iframe.src = 'about:blank';
      iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      document.body.appendChild(iframe);

      const form = document.createElement('form');
      form.method = 'POST';
      // Use the current page URL so Safari associates saved credentials with this origin.
      // The iframe absorbs the navigation; the 405/404 response doesn't matter.
      form.action = window.location.href;
      form.target = 'safari-password-save';
      form.autocomplete = 'on';

      const emailInput = document.createElement('input');
      emailInput.type = 'email';
      emailInput.name = 'username';
      emailInput.autocomplete = 'username';
      emailInput.value = email;
      form.appendChild(emailInput);

      const pwInput = document.createElement('input');
      pwInput.type = 'password';
      pwInput.name = 'password';
      pwInput.autocomplete = 'current-password';
      pwInput.value = password;
      form.appendChild(pwInput);

      document.body.appendChild(form);

      // Hand control back to React immediately — the dashboard transition is
      // now off the critical path. The form submission still runs (in the
      // same tick) so Safari sees the keystrokes-on-form and offers to save
      // credentials; we just don't gate the navigation on rAF anymore.
      // Previously double-rAF blocked onComplete for 30–100ms on slow iOS
      // devices.
      try { form.submit(); } catch { /* iframe may absorb error */ }
      onComplete();
      setTimeout(() => {
        try { form.remove(); } catch { /* already gone */ }
        try { iframe.remove(); } catch { /* already gone */ }
      }, 3000);
    } catch (_) {
      // If anything fails, still complete login
      onComplete();
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) return;
    setForgotStatus('loading');
    const result = await authService.requestPasswordReset(forgotEmail);
    if (result.ok) {
      setForgotStatus('sent');
    } else {
      setForgotError(result.error || 'Could not send reset email. Try again.');
      setForgotStatus('error');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      setError(`CRITICAL: Backend is not configured.`);
      return;
    }
    setIsLoading(true);
    setError('');
    setShowResend(false);

    try {
      const result = await hrService.login(email, password);
      if (result.user) {
        // Detect iOS: all iOS browsers use WebKit, so PasswordCredential is never
        // truly supported even if the global exists (e.g. Chrome on iOS is WKWebView).
        const ua = navigator.userAgent;
        const isIOSDevice = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;

        // "Save Password" — two strategies by platform:
        //   1. Chrome/Edge/Android browser & PWA: Credential Management API
        //   2. iOS Safari & iOS PWA (standalone): hidden form submission trick
        //
        // For iOS: the hidden form MUST be submitted while the login page DOM is
        // still mounted. If we call onLoginSuccess first, React unmounts the page
        // and Safari loses the credential context. So on iOS we submit the form
        // first (via rAF) and call onLoginSuccess in the completion callback.
        // For non-iOS: we complete login first, then save credentials async.

        if (isIOSDevice) {
          triggerSafariPasswordSave(() => {
            onLoginSuccess(result.user!);
          });
        } else {
          onLoginSuccess(result.user);

          setTimeout(() => {
            try {
              if (window.PasswordCredential) {
                const cred = new window.PasswordCredential({
                  id: email,
                  password: password,
                  name: result.user!.name || email,
                });
                navigator.credentials.store(cred).catch(() => {});
              }
            } catch (_) { /* Silently ignore */ }
          }, 300);
        }
      } else {
        const msg = result.error || 'Verification Failed. Check credentials.';
        setError(msg);
        if (msg.toLowerCase().includes('verified') || msg.toLowerCase().includes('verification')) {
          setShowResend(true);
        }
      }
    } catch (err: any) {
      setError(`System Error: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col bg-[#f7f8fa] dark:bg-[#070b14] items-center justify-center px-4 py-10 relative overflow-hidden"
      style={{ fontFamily: 'var(--dl-font-body)' }}
    >
      {/* Subtle architectural dot field — masked softly toward the edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60 dark:opacity-40"
        style={{
          backgroundImage: darkMode
            ? 'radial-gradient(rgba(148,163,184,0.16) 1px, transparent 1px)'
            : 'radial-gradient(rgba(15,23,42,0.08) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          WebkitMaskImage: 'radial-gradient(ellipse 60% 55% at 50% 48%, #000 0%, transparent 100%)',
          maskImage: 'radial-gradient(ellipse 60% 55% at 50% 48%, #000 0%, transparent 100%)',
        }}
      />

      {/* Quiet corner chrome */}
      {onBackToLanding && (
        <button
          type="button"
          onClick={onBackToLanding}
          className="fixed top-4 left-4 md:top-6 md:left-6 z-20 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 transition-colors duration-150 cursor-pointer"
        >
          <Home size={14} />
          <span>Home</span>
        </button>
      )}

      <div className="fixed top-4 right-4 md:top-6 md:right-6 z-20 flex items-center gap-2">
        {!isConfigured && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
            <span>Offline</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setDarkModePreference(darkMode ? 'light' : 'dark')}
          className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-amber-400 hover:text-slate-900 dark:hover:text-amber-300 hover:bg-white dark:hover:bg-slate-800 transition-colors duration-150 cursor-pointer"
          title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle display theme"
        >
          {darkMode ? <Sun size={16} className="text-amber-400 animate-in spin-in-90 duration-200" /> : <Moon size={16} className="text-slate-600" />}
        </button>
      </div>

      {/* Main centered stack */}
      <div className="w-full max-w-[388px] relative z-10 animate-in fade-in slide-in-from-bottom-4 duration-300">
        <div className="bg-transparent sm:bg-white sm:dark:bg-[#0d1422] sm:border sm:border-slate-200/80 sm:dark:border-slate-800/90 sm:rounded-2xl sm:shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_36px_-12px_rgba(15,23,42,0.08)] sm:dark:shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_24px_60px_-20px_rgba(0,0,0,0.75)] px-2 sm:px-8 py-4 sm:py-9 space-y-7">
          <BrandLogo
            companyName={companyName}
            subtitle={showForgot ? (forgotStatus === 'sent' ? 'Reset link sent' : 'Reset your password') : 'Sign in to Company OS'}
          />

          {/* Forgot Password Flow */}
          {showForgot ? (
            <div className="space-y-5">
              {forgotStatus === 'sent' ? (
                <div className="flex flex-col items-center gap-4 text-center py-1">
                  <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/25 flex items-center justify-center">
                    <CheckCircle2 size={22} className="text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-[280px]">
                    We sent a password reset link to <span className="font-medium text-slate-900 dark:text-slate-100">{forgotEmail}</span>. Check spam if it doesn&apos;t arrive shortly.
                  </p>
                  <button
                    type="button"
                    onClick={() => { setShowForgot(false); setForgotStatus('idle'); setForgotEmail(''); setForgotError(''); }}
                    className="group w-full h-11 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-xl font-medium text-[14px] transition-all duration-150 active:scale-[0.99] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Back to sign in</span>
                    <ArrowRight size={15} className="transition-transform duration-150 group-hover:translate-x-0.5" />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotPassword} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="forgot-email" className="block text-[12px] font-medium text-slate-700 dark:text-slate-300">
                      Work email
                    </label>
                    <div className="relative group">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-slate-700 dark:group-focus-within:text-slate-200 transition-colors pointer-events-none" size={16} />
                      <input
                        id="forgot-email"
                        type="email"
                        required
                        autoComplete="email"
                        className="w-full h-11 pl-10 pr-3.5 bg-white dark:bg-[#080d18] border border-slate-200 dark:border-slate-700/80 rounded-xl text-[14px] font-normal text-slate-900 dark:text-slate-100 outline-none transition-all duration-150 focus:border-slate-900 dark:focus:border-sky-400 focus:ring-3 focus:ring-slate-900/10 dark:focus:ring-sky-400/20 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        placeholder="name@company.com"
                        value={forgotEmail}
                        onChange={e => setForgotEmail(e.target.value)}
                      />
                    </div>
                  </div>
                  {forgotStatus === 'error' && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl border border-rose-200/80 dark:border-rose-500/25 flex items-start gap-2.5 text-[12px] leading-snug">
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <span>{forgotError}</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={forgotStatus === 'loading'}
                    className="group w-full h-11 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-xl font-medium text-[14px] transition-all duration-150 active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {forgotStatus === 'loading' ? (
                      <RefreshCw className="animate-spin" size={16} />
                    ) : (
                      <>
                        <span>Send reset link</span>
                        <ArrowRight size={15} className="transition-transform duration-150 group-hover:translate-x-0.5" />
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowForgot(false); setForgotStatus('idle'); setForgotError(''); }}
                    className="w-full py-1.5 text-[12px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors duration-150 cursor-pointer"
                  >
                    Back to sign in
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4" autoComplete="on" method="post" action=".">
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-[12px] font-medium text-slate-700 dark:text-slate-300">
                    Email
                  </label>
                  <div className="relative group">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-slate-700 dark:group-focus-within:text-slate-200 transition-colors pointer-events-none" size={16} />
                    <input
                      id="login-email"
                      type="email"
                      name="email"
                      autoComplete="username"
                      required
                      className="w-full h-11 pl-10 pr-3.5 bg-white dark:bg-[#080d18] border border-slate-200 dark:border-slate-700/80 rounded-xl text-[14px] font-normal text-slate-900 dark:text-slate-100 outline-none transition-all duration-150 focus:border-slate-900 dark:focus:border-sky-400 focus:ring-3 focus:ring-slate-900/10 dark:focus:ring-sky-400/20 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="name@company.com"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-password" className="text-[12px] font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => { setShowForgot(true); setForgotEmail(email); setForgotStatus('idle'); setForgotError(''); }}
                      className="text-[12px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors duration-150 cursor-pointer"
                    >
                      Forgot?
                    </button>
                  </div>
                  <div className="relative group">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-slate-700 dark:group-focus-within:text-slate-200 transition-colors pointer-events-none" size={16} />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete="current-password"
                      required
                      className="w-full h-11 pl-10 pr-10 bg-white dark:bg-[#080d18] border border-slate-200 dark:border-slate-700/80 rounded-xl text-[14px] font-normal text-slate-900 dark:text-slate-100 outline-none transition-all duration-150 focus:border-slate-900 dark:focus:border-sky-400 focus:ring-3 focus:ring-slate-900/10 dark:focus:ring-sky-400/20 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors duration-150 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl border border-rose-200/80 dark:border-rose-500/25 space-y-2 animate-in fade-in duration-200">
                  <div className="flex items-start gap-2.5 text-[12px] font-medium leading-snug">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span className="flex-1">{error}</span>
                    {showResend && (
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/30 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/20 transition-colors cursor-pointer"
                      >
                        <Send size={10} /> Resend
                      </button>
                    )}
                  </div>
                  {showResend && (
                    <p className="text-[11px] text-rose-600/85 dark:text-rose-300/80 leading-snug pl-6">
                      Check your spam folder before resending — emails from <span className="font-mono">director.marketing@eco-globalbd.com</span> may land there.
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="group w-full h-11 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-xl font-medium text-[14px] tracking-[-0.01em] transition-all duration-150 active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-60 mt-1 cursor-pointer"
              >
                {isLoading ? (
                  <RefreshCw className="animate-spin" size={16} />
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight size={15} className="transition-transform duration-150 group-hover:translate-x-0.5" />
                  </>
                )}
              </button>

              {onRegisterClick && (
                <button
                  type="button"
                  onClick={onRegisterClick}
                  className="w-full h-10 bg-transparent hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-xl font-medium text-[13px] transition-colors duration-150 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Building2 size={14} /> Register organization
                </button>
              )}
            </form>
          )}
        </div>

        {/* Quiet single-row footer beneath card */}
        <div className="mt-5 flex flex-col items-center gap-2">
          <div className="flex items-center justify-center gap-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            {!isInstalled && (
              <>
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-700 dark:hover:text-slate-300 transition-colors duration-150 cursor-pointer"
                >
                  <Download size={11} />
                  <span>{isIOS && !canPrompt ? 'App guide' : 'Install'}</span>
                </button>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              </>
            )}
            <button
              type="button"
              onClick={handleCheckForUpdates}
              className="inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-700 dark:hover:text-slate-300 transition-colors duration-150 cursor-pointer"
              title="Check for app updates without signing out"
            >
              <RefreshCw size={11} />
              <span>Updates</span>
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={handleSystemReset}
              className="inline-flex items-center gap-1 whitespace-nowrap hover:text-rose-600 dark:hover:text-rose-400 transition-colors duration-150 cursor-pointer"
              title="Clear all app data and reload (destructive — signs you out)"
            >
              <RotateCcw size={11} />
              <span>Reset cache</span>
            </button>
          </div>

          {!onRegisterClick && (
            <p className="text-[11px] text-slate-400/90 dark:text-slate-500/90 text-center">
              Internal portal · Contact HR for access
            </p>
          )}
        </div>
      </div>

      {/* Installation Instructions Popup */}
      {showInstallHelp && (
        <div
          className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-label="Install Guide"
          onClick={() => setShowInstallHelp(false)}
        >
          <div
            className="bg-white dark:bg-[#0d1422] w-full max-w-sm rounded-2xl p-6 shadow-2xl animate-in slide-in-from-bottom-4 duration-200 border border-slate-200 dark:border-slate-800"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Download size={15} className="text-slate-500 dark:text-slate-400" />
                <span>Install app</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowInstallHelp(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-4">
                <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  To install on iPhone or iPad:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0"><Share size={15} /></div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Tap <strong className="font-semibold">Share</strong> in Safari</div>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-800 dark:text-slate-100 font-semibold text-sm shrink-0">+</div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Select <strong className="font-semibold">Add to Home Screen</strong></div>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-800 dark:text-slate-100 font-semibold text-[10px] shrink-0">Add</div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Tap <strong className="font-semibold">Add</strong> in the top right</div>
                  </div>
                </div>
              </div>
            ) : isMobile ? (
              <div className="space-y-4">
                <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  For the best experience, open this page in <strong className="font-medium text-slate-700 dark:text-slate-200">Google Chrome</strong>:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"><MoreVertical size={15} /></div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Tap the browser menu (<strong className="font-semibold">⋮</strong> or <strong className="font-semibold">⋯</strong>)</div>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0"><Download size={15} /></div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Choose <strong className="font-semibold">Install app</strong> or <strong className="font-semibold">Add to Home screen</strong></div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  If the automatic prompt didn&apos;t appear:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"><MoreVertical size={15} /></div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Open the browser menu (<strong className="font-semibold">⋮</strong>)</div>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 rounded-xl">
                    <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0"><Download size={15} /></div>
                    <div className="text-[13px] text-slate-700 dark:text-slate-200">Select <strong className="font-semibold">Install app</strong></div>
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowInstallHelp(false)}
              className="w-full h-10 mt-5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-xl font-medium text-[13px] transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;
