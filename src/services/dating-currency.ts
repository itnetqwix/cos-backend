/** USD is the Founding Hippie Mates base. Tweak rates here only. */
export const DATING_USD_BASE = {
  monthly: 4.2,
  yearly: 42,
  yearlySavePercent: 17,
} as const;

export const DATING_USD_RATES = {
  USD: 1,
  INR: 83.5,
  RUB: 92,
} as const;

export type DatingCurrencyCode = keyof typeof DATING_USD_RATES;

export const DATING_CURRENCY_SYMBOL: Record<DatingCurrencyCode, string> = {
  USD: '$',
  INR: '₹',
  RUB: '₽',
};

const COUNTRY_CURRENCY: Record<string, DatingCurrencyCode> = {
  us: 'USD',
  usa: 'USD',
  'united states': 'USD',
  'united states of america': 'USD',
  in: 'INR',
  india: 'INR',
  ru: 'RUB',
  russia: 'RUB',
  'russian federation': 'RUB',
};

export function normalizeCountryKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function currencyForCountry(
  country?: string | null,
  locale?: string | null,
): DatingCurrencyCode {
  const fromCountry = COUNTRY_CURRENCY[normalizeCountryKey(country)];
  if (fromCountry) return fromCountry;
  const region = (locale ?? '').split(/[-_]/)[1]?.toLowerCase();
  if (region && COUNTRY_CURRENCY[region]) return COUNTRY_CURRENCY[region];
  const language = (locale ?? '').split(/[-_]/)[0]?.toLowerCase();
  if (language === 'hi') return 'INR';
  if (language === 'ru') return 'RUB';
  return 'USD';
}

export function convertUsd(amountUsd: number, currency: DatingCurrencyCode): number {
  const converted = amountUsd * DATING_USD_RATES[currency];
  if (currency === 'USD') return Math.round(converted * 100) / 100;
  return Math.round(converted);
}

export function formatDatingMoney(amount: number, currency: DatingCurrencyCode): string {
  const symbol = DATING_CURRENCY_SYMBOL[currency];
  if (currency === 'USD') {
    return Number.isInteger(amount)
      ? `${symbol}${amount}`
      : `${symbol}${amount.toFixed(2)}`;
  }
  return `${symbol}${amount.toLocaleString('en-US')}`;
}

export function foundingPriceQuote(country?: string | null, locale?: string | null) {
  const currency = currencyForCountry(country, locale);
  const monthly = convertUsd(DATING_USD_BASE.monthly, currency);
  const yearly = convertUsd(DATING_USD_BASE.yearly, currency);
  return {
    currency,
    monthly,
    yearly,
    monthlyLabel: `${formatDatingMoney(monthly, currency)}/mo`,
    yearlyLabel: `${formatDatingMoney(yearly, currency)}/yr`,
    savePercent: DATING_USD_BASE.yearlySavePercent,
  };
}
