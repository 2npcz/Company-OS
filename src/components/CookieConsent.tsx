
import React, { useState, useEffect } from 'react';

const GA_ID = 'G-KNNWM2N5NL';
const STORAGE_KEY = 'openhr-cookie-consent';

function loadGoogleAnalytics() {
  if (document.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${GA_ID}"]`)) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(script);

  (window as any).dataLayer = (window as any).dataLayer || [];
  (window as any).gtag = function(..._args: any[]) { (window as any).dataLayer.push(arguments); };
  (window as any).gtag('js', new Date());
  (window as any).gtag('config', GA_ID);
}

const CookieConsent: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [hiddenOnRoute, setHiddenOnRoute] = useState(() =>
    typeof window !== 'undefined' && window.location.hash.startsWith('#/attendance') && !window.location.hash.startsWith('#/attendance-')
  );

  useEffect(() => {
    const checkRoute = () => {
      const h = window.location.hash;
      setHiddenOnRoute(h === '#/attendance' || h.startsWith('#/attendance?') || h.startsWith('#/attendance/'));
    };
    window.addEventListener('hashchange', checkRoute);
    return () => window.removeEventListener('hashchange', checkRoute);
  }, []);

  useEffect(() => {
    const consent = localStorage.getItem(STORAGE_KEY);
    if (consent === 'accepted') {
      loadGoogleAnalytics();
    } else if (!consent) {
      setVisible(true);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem(STORAGE_KEY, 'accepted');
    loadGoogleAnalytics();
    setVisible(false);
    window.dispatchEvent(new Event('openhr-cookie-consent-change'));
  };

  const handleDecline = () => {
    localStorage.setItem(STORAGE_KEY, 'declined');
    setVisible(false);
    window.dispatchEvent(new Event('openhr-cookie-consent-change'));
  };

  if (!visible || hiddenOnRoute) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 md:left-auto md:right-4 md:bottom-4 md:max-w-lg z-[90] p-3 md:p-0">
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-300 flex-1">
          We use cookies and analytics to improve your experience. You can accept or decline tracking.
        </p>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={handleDecline}
            className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            Decline
          </button>
          <button
            onClick={handleAccept}
            className="px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary-hover rounded-lg transition-colors"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
};

export default CookieConsent;
