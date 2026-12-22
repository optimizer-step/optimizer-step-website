/*
 * Optimizer Step — site settings. Edit this file, then run `python scripts/build_pages.py`.
 *
 * enrollmentEndpoint  The Google Apps Script web app URL (ends in /exec): waitlist and webinar signups,
 *                     quizzes, live cohort prices and seats, and payments. See backend/apps-script/README.md.
 *
 * Tracking IDs: paste an ID and that tool loads on every page. Leave empty to keep it off.
 *   ga4MeasurementId    "G-XXXXXXXXXX"  (Google Analytics 4)
 *   metaPixelId         "123456789012345" (Meta / Instagram / Facebook ads)
 *   googleAdsId         "AW-123456789"  (Google / YouTube ads)
 *   googleAdsLeadLabel  conversion label for sign-ups, e.g. "AbC-D_efG-h12_34-567"
 *   clarityProjectId    "abcdefghij"    (Microsoft Clarity heatmaps and recordings)
 */
window.OS_CONFIG = {
  enrollmentEndpoint: "https://script.google.com/macros/s/AKfycbwIJKFScnpdf3f6hOsWhtm7kzTjuc5_8yj7oHDtSJPnXf7vkKjtG61HE3I_s4SQFKFX/exec",
  tracking: {
    ga4MeasurementId: "G-S37Q4VM880", // property "optimizerstep.com" in account "Optimizer Step" (admin@optimizerstep.com)
    metaPixelId: "1131433136148670", // dataset "Optimizer Step website" in the Optimizer Step business portfolio
    googleAdsId: "",
    googleAdsLeadLabel: "",
    clarityProjectId: ""
  }
};
