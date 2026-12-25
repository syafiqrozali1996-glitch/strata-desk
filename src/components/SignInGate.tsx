import { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { SIGN_IN_BACKDROP_PATH } from '../lib/constants';
import { signInWithGoogle } from '../firebase';

interface SignInGateProps {
  onContinueGuest: () => void;
}

export function SignInGate({ onContinueGuest }: SignInGateProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogle = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] grid lg:grid-cols-12">
      {/* Left Architectural Visual */}
      <div className="relative lg:col-span-7 min-h-[280px] lg:min-h-screen overflow-hidden bg-[#0F172A] flex flex-col justify-between p-8 lg:p-14">
        {!imgFailed && (
          <img
            src={SIGN_IN_BACKDROP_PATH}
            alt="Minimalist institutional quantitative trading desk"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/55 to-[#0B0F17]/30"
        />

        <div className="relative z-10 flex items-center justify-between">
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            Strata Desk
          </span>
          <span className="text-xs text-slate-400">
            Equities · Crypto · Futures · Prop Firms
          </span>
        </div>

        <div className="relative z-10 max-w-xl mt-16 lg:mt-0">
          <h1
            className="font-display text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-white leading-[1.1]"
            style={{ textWrap: 'balance' }}
          >
            Autonomous scalping with live risk discipline and self-improving rules.
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-slate-300 max-w-lg">
            Connect equity, perpetual crypto, CME futures, and prop firm evaluation adapters in one workspace. Audit closed trades with Gemini, validate parameter mutations in the backtester, and enforce drawdown caps before orders hit the tape.
          </p>

          <div className="mt-8 grid grid-cols-3 gap-6 border-t border-slate-700/60 pt-6">
            <div>
              <div className="font-mono tabular-nums text-xl font-semibold text-white">9</div>
              <div className="text-xs text-slate-400 mt-1">Broker & prop adapters</div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-xl font-semibold text-white">10</div>
              <div className="text-xs text-slate-400 mt-1">Bounded strategy levers</div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-xl font-semibold text-white">24/7</div>
              <div className="text-xs text-slate-400 mt-1">Drawdown & spread guards</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-5 flex items-center justify-center p-8 lg:p-14 bg-[#0B0F17] border-t lg:border-t-0 lg:border-l border-slate-800/80">
        <div className="w-full max-w-sm">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Open your desk
          </h2>
          <p className="text-sm text-slate-400 mt-2 leading-relaxed">
            Sign in with Google to save your broker routing rules, strategy generations, risk thresholds, trade journal, and backtest snapshots across sessions.
          </p>

          {error && (
            <div className="mt-5 p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="mt-8 space-y-3">
            <button
              onClick={handleGoogle}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 text-sm font-semibold rounded-lg bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <span>{loading ? 'Connecting account...' : 'Sign in with Google'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>

            <button
              onClick={onContinueGuest}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium rounded-lg border border-slate-700/80 bg-[#111827] text-slate-200 hover:bg-[#161F30] transition-colors cursor-pointer"
            >
              <span>Explore local paper session</span>
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800/80 flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Paper simulation runs immediately with no broker keys needed. Live broker credentials remain strictly server-side environment variables and are never entered or stored in the browser.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
