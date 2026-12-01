/**
 * Branding and product constants. Change these to rebrand the product.
 * The installer name/icon are set in electron-builder.yml and build/ (see README "Rebranding").
 */
export const APP_CONFIG = {
  name: 'EstateOS',
  nameBn: 'এস্টেটওএস',
  tagline: 'Real Estate ERP for Bangladesh',
  vendor: 'EstateOS',
  supportEmail: 'support@example.com',
  website: 'https://example.com',
  /** Auto-update feed (electron-updater "generic" provider). Overridable in Settings → Updates. */
  updateUrl: 'https://example.com/updates/estateos',
  /** Default accent (Fluent brand ramp seed). */
  defaultAccent: 'teal',
  /** Days the app runs without a license key (trial). */
  trialDays: 30,
  /** Days after license expiry before features lock. */
  licenseGraceDays: 15,
  /** Session idle timeout in minutes (0 = never). Overridable in settings. */
  sessionTimeoutMin: 30,
  maxLoginAttempts: 5,
  lockoutMinutes: 10
} as const

export type AppConfig = typeof APP_CONFIG
