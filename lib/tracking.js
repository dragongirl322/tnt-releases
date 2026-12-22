function compactTracking(value) {
  return String(value || "").replace(/[\s-]/g, "").toUpperCase();
}

function isUps(code) {
  return /^1Z[A-Z0-9]{16}$/.test(code);
}

function isUsps(code) {
  if (/^[A-Z]{2}\d{9}US$/.test(code)) return true;
  if (/^9[0-9]{19,21}$/.test(code)) return true;
  if (/^(91|92|93|94|95)\d{18,20}$/.test(code)) return true;
  return false;
}

function isFedex(code) {
  if (/^DT\d{12}$/.test(code)) return true;
  if (/^\d{12}$/.test(code) || /^\d{15}$/.test(code)) return true;
  if (/^\d{20}$/.test(code) || /^\d{22}$/.test(code)) return true;
  return false;
}

function isDhl(code) {
  return /^\d{10}$/.test(code) || /^\d{11}$/.test(code) || /^JJD[A-Z0-9]+$/.test(code);
}

/**
 * Recognize a carrier from a tracking number.
 * Unknown but non-empty numbers still get a copy action, with no tracking URL.
 */
export function trackingInfo(value) {
  const number = String(value || "").trim();
  if (!number) {
    return { number: "", carrier: "", url: "", copyable: false };
  }
  const code = compactTracking(number);
  let carrier = "";
  let url = "";
  if (isUps(code)) {
    carrier = "UPS";
    url = `https://www.ups.com/track?tracknum=${encodeURIComponent(code)}`;
  } else if (isUsps(code)) {
    carrier = "USPS";
    url = `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(code)}`;
  } else if (isFedex(code)) {
    carrier = "FedEx";
    url = `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(code)}`;
  } else if (isDhl(code)) {
    carrier = "DHL";
    url = `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${encodeURIComponent(code)}`;
  }
  return { number, carrier, url, copyable: true };
}
