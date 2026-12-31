import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, CheckCircle2, AlertCircle, RefreshCw, ArrowRight } from 'lucide-react';
import { authService } from '../services/auth.service';
import { supabase } from '../services/supabase';

interface ResetPasswordProps {
  onFinished: () => void;
}

export const ResetPassword: React.FC<ResetPasswordProps> = ({ onFinished }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [error, setError] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let active = true;

    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search);
    const urlError =
      hashParams.get('error_description') ||
      searchParams.get('error_description') ||
      '';

    if (urlError) {
      setError(decodeURIComponent(urlError.replace(/\+/g, ' ')));
      setStatus('error');
      setCheckingSession(false);
      return;
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
        setHasSession(true);
        setCheckingSession(false);
        setError('');
        if (window.location.hash.includes('access_token=')) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session) {
        setHasSession(true);
        setCheckingSession(false);
      } else {
        // Give supabase-js a moment to finish parsing URL hash/code tokens
        setTimeout(async () => {
          if (!active) return;
          const { data: { session: retrySession } } = await supabase.auth.getSession();
          if (!active) return;
          setHasSession(Boolean(retrySession));
          setCheckingSession(false);
        }, 1200);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setStatus('loading');
    const result = await authService.finalizePasswordReset('', password);
    if (result.ok) {
      setStatus('success');
    } else {
      setStatus('error');
      setError(result.error || 'Failed to update password. Please request a new reset link.');
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-6 bg-[#f8fafc] dark:bg-slate-950 relative overflow-hidden">
      <div className="absolute top-[-10%] right-[-10%] w-[40%] h-[40%] bg-primary-light blur-[100px] rounded-full -z-10"></div>
      <div className="absolute bottom-[-10%] left-[-10%] w-[40%] h-[40%] bg-teal-500/5 blur-[100px] rounded-full -z-10"></div>

      <div className="w-full max-w-[400px] animate-in fade-in zoom-in-95 duration-300">
        <div className="bg-white dark:bg-slate-900 md:shadow-[0_8px_30px_rgb(0,0,0,0.04)] md:border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-8 md:p-12 space-y-8">

            <div className="flex flex-col items-center gap-3 text-center">
              <div className="p-4 bg-primary-light rounded-2xl">
                <Lock size={28} className="text-primary" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Set New Password</h2>
                <p className="text-xs text-slate-400 mt-1">Choose a strong password for your account.</p>
              </div>
            </div>

            {status === 'success' ? (
              <div className="flex flex-col items-center gap-6 text-center py-4">
                <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 rounded-full">
                  <CheckCircle2 size={40} className="text-emerald-500" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Password updated!</p>
                  <p className="text-xs text-slate-400 mt-1">You can now log in with your new password.</p>
                </div>
                <button
                  onClick={onFinished}
                  className="w-full py-4 bg-primary text-white rounded-xl font-semibold text-xs uppercase tracking-[0.2em] shadow-sm hover:bg-primary-hover active:scale-[0.97] transition-all flex items-center justify-center gap-3"
                >
                  Go to Login <ArrowRight size={16} />
                </button>
              </div>
            ) : checkingSession ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <RefreshCw className="animate-spin text-primary" size={24} />
                <p className="text-xs font-medium text-slate-400">Verifying your reset link...</p>
              </div>
            ) : !hasSession ? (
              <div className="flex flex-col items-center gap-5 text-center py-2">
                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl border border-rose-100 dark:border-rose-900/50 flex items-center gap-3 text-xs font-medium text-left">
                  <AlertCircle size={16} className="flex-shrink-0" />
                  <span>{error || 'This reset link is invalid or has already been used. Please request a new reset link from the login page.'}</span>
                </div>
                <button
                  type="button"
                  onClick={onFinished}
                  className="w-full py-4 bg-primary text-white rounded-xl font-semibold text-xs uppercase tracking-[0.2em] shadow-sm hover:bg-primary-hover active:scale-[0.97] transition-all flex items-center justify-center gap-3"
                >
                  Back to Login <ArrowRight size={16} />
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-semibold text-slate-400 uppercase tracking-widest px-1">New Password</label>
                  <div className="relative group">
                    <Lock className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors z-10" size={18} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      className="w-full pl-14 pr-12 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-slate-100 outline-none transition-all focus:bg-white dark:focus:bg-slate-900 focus:border-primary focus:ring-4 focus:ring-primary-light placeholder:text-slate-300"
                      placeholder="Min. 8 characters"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                    />
                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 hover:text-primary transition-colors z-10 p-1">
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-semibold text-slate-400 uppercase tracking-widest px-1">Confirm Password</label>
                  <div className="relative group">
                    <Lock className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors z-10" size={18} />
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      className="w-full pl-14 pr-12 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-slate-100 outline-none transition-all focus:bg-white dark:focus:bg-slate-900 focus:border-primary focus:ring-4 focus:ring-primary-light placeholder:text-slate-300"
                      placeholder="Repeat your password"
                      value={confirm}
                      onChange={e => setConfirm(e.target.value)}
                    />
                    <button type="button" onClick={() => setShowConfirm(!showConfirm)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 hover:text-primary transition-colors z-10 p-1">
                      {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                {(error || status === 'error') && (
                  <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl border border-rose-100 dark:border-rose-900/50 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-wider">
                    <AlertCircle size={14} className="flex-shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={status === 'loading'}
                  className="w-full py-4 bg-primary text-white rounded-xl font-semibold text-xs uppercase tracking-[0.2em] shadow-sm hover:bg-primary-hover active:scale-[0.97] transition-all flex items-center justify-center gap-3 disabled:opacity-70"
                >
                  {status === 'loading' ? <RefreshCw className="animate-spin" size={18} /> : <>Update Password <ArrowRight size={16} /></>}
                </button>

                <button
                  type="button"
                  onClick={onFinished}
                  className="w-full py-2.5 text-slate-400 text-[10px] font-semibold uppercase tracking-widest hover:text-primary transition-colors"
                >
                  Cancel — Back to Login
                </button>
              </form>
            )}
          </div>
        </div>
        <p className="text-center mt-6 text-[8px] font-semibold text-slate-300 uppercase tracking-[0.4em]">v3.0 Multi-Tenant</p>
      </div>
    </div>
  );
};

export default ResetPassword;
