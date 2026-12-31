/**
 * Content Security Policy (CSP) configuration
 * Implements security headers to prevent XSS, clickjacking, and other attacks
 */

// Generate a nonce for inline scripts (for development)
export const generateNonce = (): string => {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array));
};

// CSP directives configuration
export const getCSPDirectives = (nonce?: string): Record<string, string[]> => {
  const directives: Record<string, string[]> = {
    // Default policy for all resources
    'default-src': ["'self'"],
    
    // Scripts: self, inline with nonce (for Vite), and trusted CDNs
    'script-src': [
      "'self'",
      nonce ? `'nonce-${nonce}'` : '',
      // Remove 'strict-dynamic' as it blocks our lazy-loaded modules
      // "'strict-dynamic'", // This was blocking dynamic imports
      'https:', // For CDNs in production
      (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'development') ? "'unsafe-inline'" : '', // Only for dev
      "'unsafe-eval'", // Required for React lazy loading and service worker
    ].filter(Boolean),
    
    // Styles: self, inline (for styled components), and trusted CDNs
    'style-src': [
      "'self'",
      "'unsafe-inline'", // Required for inline styles and styled-components
    ],
    
    // Images: self, data URIs (for inline images), and https
    'img-src': [
      "'self'",
      'data:',
      'blob:',
      'https:',
    ],
    
    // Fonts: self only — Inter and IBM Plex Mono are self-hosted from
    // public/fonts/ (30 Aug 2026); the Google Fonts hosts left both CSPs the
    // same day, so no visitor IP reaches Google
    'font-src': [
      "'self'",
    ],
    
    // Connect: self and API endpoints
    'connect-src': [
      "'self'",
      'ws:', // WebSocket for Vite HMR
      'wss:',
      'https://api.exchangerate-api.com', // Exchange rate API (today's display rates)
      // ECB historical reference rates (frankfurter.dev). This origin was
      // MISSING for the first weeks the history service shipped: dev servers
      // send no CSP, so every local verification passed while production
      // blocked the fetch and silently pinned every user in the degraded
      // unit-for-unit state. connectSrcCoversFetchOrigins.test.ts now fails
      // if either policy (this one or vercel.json's header) drops a fetch
      // origin — the browser enforces the INTERSECTION of the two.
      'https://api.frankfurter.dev',
      'https://cdn.jsdelivr.net', // CDN for libraries
      // The PRODUCTION Clerk frontend API — the instance's own subdomain of
      // the app's domain, which no wildcard below covers. Absent, the moment
      // the pk_live key ships every auth call is CSP-refused and sign-in
      // dies exactly the way the currency provider did (#397): clean in
      // every local check, dead only in production, because dev servers send
      // no CSP. Both policies carry it; the browser enforces their
      // intersection. The publishable key names exactly this host; the
      // pre-rename one (clerk.wealthtrackerpro.co.uk) was retired at the
      // phase-6 cutover, 28 Oct 2026, two days after Clerk's domain moved.
      'https://clerk.reckley.co.uk',
      // Turnstile's own telemetry/result calls from the widget.
      'https://challenges.cloudflare.com',
      'https://*.clerk.accounts.dev', // Clerk authentication (dev instance)
      'https://clerk.com',
      'https://*.clerk.com',
      'https://api.stripe.com', // Stripe payments
      'https://*.supabase.co', // Supabase backend
      'https://supabase.co',
      // Sentry error ingest — without this every production error report is
      // refused by CSP and monitoring is silently blind.
      'https://*.sentry.io',
    ],
    
    // Media: self and blob (for generated content)
    'media-src': [
      "'self'",
      'blob:',
    ],
    
    // Objects: none (no plugins)
    'object-src': ["'none'"],
    
    // Frame ancestors: none (prevent clickjacking)
    'frame-ancestors': ["'none'"],
    
    // Frame sources: self, Stripe, and a PDF attached to a transaction, which
    // the browser's own viewer draws from memory (components/attachments).
    'frame-src': [
      "'self'",
      'blob:',
      'https://js.stripe.com',
      'https://hooks.stripe.com',
      // Cloudflare Turnstile — Clerk's PRODUCTION bot protection renders in
      // this iframe. Dev instances skip bot protection entirely, so the very
      // first production sign-up (25 Aug) was the first time this frame ever
      // loaded — and the header policy admitted it while this one refused:
      // "The CAPTCHA failed to load", intersection enforcement again.
      'https://challenges.cloudflare.com',
    ],
    
    // Worker sources: self and blob for service workers
    'worker-src': [
      "'self'",
      'blob:',
    ],
    
    // Base URI: self only
    'base-uri': ["'self'"],
    
    // Form action: self only
    'form-action': ["'self'"],
    
    // Upgrade insecure requests
    'upgrade-insecure-requests': [],
    
    // Block all mixed content
    'block-all-mixed-content': [],
  };

  // Remove empty directives
  Object.keys(directives).forEach(key => {
    if (directives[key].length === 0) {
      delete directives[key];
    }
  });

  return directives;
};

// Convert directives to CSP header string
export const getCSPHeader = (nonce?: string): string => {
  const directives = getCSPDirectives(nonce);
  
  return Object.entries(directives)
    .map(([key, values]) => {
      if (values.length === 0) {
        return key;
      }
      return `${key} ${values.join(' ')}`;
    })
    .join('; ');
};

// Security headers configuration
export const getSecurityHeaders = (): Record<string, string> => {
  return {
    // Prevent XSS attacks
    'X-XSS-Protection': '1; mode=block',
    
    // Prevent MIME type sniffing
    'X-Content-Type-Options': 'nosniff',
    
    // Prevent clickjacking
    'X-Frame-Options': 'DENY',
    
    // Enable HSTS (HTTP Strict Transport Security)
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    
    // Referrer policy
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    
    // Permissions policy (replaces Feature-Policy)
    'Permissions-Policy': [
      'accelerometer=()',
      'camera=()',
      'geolocation=()',
      'gyroscope=()',
      'magnetometer=()',
      'microphone=()',
      'payment=()',
      'usb=()',
    ].join(', '),
  };
};

// Apply CSP meta tag to document (for client-side enforcement)
const securityLogger = typeof console !== 'undefined' ? console : { error: () => {} };

export const applyCSPMetaTag = (): void => {
  if (typeof document === 'undefined') return;
  
  // Remove any existing CSP meta tags
  const existingCSP = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  if (existingCSP) {
    existingCSP.remove();
  }

  // Create new CSP meta tag. frame-ancestors is stripped: browsers IGNORE it
  // when delivered via <meta> and log a console error saying so — it is
  // enforced by the real header (vercel.json).
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = getCSPHeader()
    .split('; ')
    .filter(directive => !directive.startsWith('frame-ancestors'))
    .join('; ');
  document.head.appendChild(meta);
};

// Check for CSP violations and report them
export const setupCSPReporting = (): void => {
  if (typeof window !== 'undefined' && 'SecurityPolicyViolationEvent' in window && typeof document !== 'undefined') {
    document.addEventListener('securitypolicyviolation', (e: SecurityPolicyViolationEvent) => {
      // The WHERE goes in the MESSAGE, not a collapsed object: a violation
      // whose origin you have to expand a console group to find is a
      // violation nobody chases. (Chasing a production `eval` block is
      // exactly how this line earned its keep.)
      const origin = e.sourceFile
        ? `${e.sourceFile}:${e.lineNumber}:${e.columnNumber}`
        : 'unknown source';
      securityLogger.error(
        `CSP Violation: "${e.blockedURI}" blocked by ${e.violatedDirective} at ${origin}`,
        {
          blockedURI: e.blockedURI,
          violatedDirective: e.violatedDirective,
          effectiveDirective: e.effectiveDirective,
          disposition: e.disposition,
          documentURI: e.documentURI,
          sourceFile: e.sourceFile,
          lineNumber: e.lineNumber,
          columnNumber: e.columnNumber,
          statusCode: e.statusCode,
        }
      );

      // Report it: a CSP violation in production is either an attack signal
      // or a broken feature, and both deserve to reach monitoring rather
      // than living in one user's console. (Sentry ingest itself was blocked
      // by this very policy until the connect-src fix — hence the guard
      // against reporting a violation caused by reporting.)
      const isProduction = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'production';
      if (isProduction && !e.blockedURI.includes('sentry')) {
        void import('../lib/sentry').then(({ captureMessage }) => {
          captureMessage(
            `CSP violation: ${e.blockedURI} blocked by ${e.violatedDirective}`,
            'warning',
            {
              blockedURI: e.blockedURI,
              violatedDirective: e.violatedDirective,
              sourceFile: e.sourceFile,
              lineNumber: e.lineNumber,
              columnNumber: e.columnNumber,
              documentURI: e.documentURI,
            }
          );
        }).catch(() => {
          // Monitoring must never break the app it monitors.
        });
      }
    });
  }
};

// Vite plugin configuration helper
interface ViteLikeServer {
  middlewares: {
    use: (handler: (req: unknown, res: { setHeader: (key: string, value: string) => void; locals?: Record<string, unknown> }, next: () => void) => void) => void;
  };
}

interface ExpressLikeResponse {
  setHeader: (key: string, value: string) => void;
  locals: Record<string, unknown>;
}

type NextFunction = () => void;

export const viteCSPPlugin = () => {
  return {
    name: 'csp-header',
    configureServer(server: ViteLikeServer) {
      server.middlewares.use((_req, res, next) => {
        const nonce = generateNonce();
        const cspHeader = getCSPHeader(nonce);
        const securityHeaders = getSecurityHeaders();

        // Set CSP header
        res.setHeader('Content-Security-Policy', cspHeader);
        
        // Set other security headers
        Object.entries(securityHeaders).forEach(([key, value]) => {
          res.setHeader(key, value);
        });

        // Store nonce for use in HTML
        res.locals = res.locals || {};
        res.locals.nonce = nonce;

        next();
      });
    },
  };
};

// Express/Node.js middleware for production
export const cspMiddleware = (_req: unknown, res: ExpressLikeResponse, next: NextFunction) => {
  const nonce = generateNonce();
  const cspHeader = getCSPHeader(nonce);
  const securityHeaders = getSecurityHeaders();

  // Set CSP header
  res.setHeader('Content-Security-Policy', cspHeader);
  
  // Set other security headers
  Object.entries(securityHeaders).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  // Make nonce available to templates
  res.locals.nonce = nonce;

  next();
};
